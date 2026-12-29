//! PandaLive（pandalive.co.kr / 팬더티비）
//!
//! 接口 2026-12 实测（参考 yt-dlp pandatv / streamlink pandalive 的调法）：
//!
//! 1. 直播列表 `GET /v1/live/index?offset=&limit=` → `list[]` + `page{offset,limit,total,page,lastPage}`。
//!    服务端**不支持**按分区过滤（category 参数无效），limit 上限在 50~152 之间，用 50 稳妥；
//!    分区只能把列表拉回来在本地筛。
//! 2. 房间详情 + 播放 `POST /v1/live/play`（form: `action=watch&userId=<频道id>`）
//!    → `media{title,userNick,user,thumbUrl,userImg,isLive,isPw,...}` + `PlayList.hls[0].url`（m3u8，带 token）。
//!    失败时 `result=false` + `errorData.code`：castEnd（未开播/不存在）、needAdult、needLogin、needPw…
//! 3. 离线房间用 `POST /v1/member/bj`（form: `userId=`）的 `bjInfo` 补昵称/头像。
//!
//! 站点没有分类列表接口、搜索接口也没找到：分区按列表项里的 `category` 字段固定 5 个，
//! 搜索直接返回空。弹幕不做（平台信息里 danmaku=false）。

use crate::model::*;
use crate::net;
use crate::proxy;
use serde_json::Value;

const API: &str = "https://api.pandalive.co.kr";
const REFERER: &str = "https://www.pandalive.co.kr/";
const PAGE_SIZE: u32 = 50;
/// 本地筛分区时最多翻这么多页，防止接口异常时死循环
const MAX_PAGES: u32 = 10;

/// (接口 category 字段, 显示名)
const CATS: &[(&str, &str)] = &[
    ("ind", "个人"),
    ("talk", "聊天"),
    ("music", "音乐"),
    ("etc", "其他"),
];

fn cat_name(c: &str) -> String {
    CATS.iter()
        .find(|(k, _)| *k == c)
        .map(|(_, n)| n.to_string())
        .unwrap_or_else(|| c.to_string())
}

fn hdr() -> Vec<(String, String)> {
    vec![
        ("Referer".into(), REFERER.into()),
        ("Origin".into(), "https://www.pandalive.co.kr".into()),
    ]
}

fn clean(id: &str) -> String {
    id.trim()
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or(id)
        .split(['?', '#'])
        .next()
        .unwrap_or(id)
        .trim()
        .to_string()
}

pub async fn categories() -> Result<Vec<Category>, String> {
    let mut out = vec![Category {
        id: "all".into(),
        name: "全部".into(),
        children: vec![],
    }];
    for (id, name) in CATS {
        out.push(Category {
            id: (*id).into(),
            name: (*name).into(),
            children: vec![],
        });
    }
    Ok(out)
}

/// 拉一页直播列表（服务端分页）
async fn fetch_page(offset: u32) -> Result<(Vec<Value>, bool), String> {
    let c = net::via_proxy();
    let url = format!("{API}/v1/live/index?offset={offset}&limit={PAGE_SIZE}");
    let v: Value = c
        .get(&url)
        .header("Referer", "https://www.pandalive.co.kr/live")
        .send()
        .await
        .map_err(|e| format!("PandaLive 请求失败（请检查代理设置）：{e}"))?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    if v["result"].as_bool() == Some(false) {
        return Err(format!(
            "PandaLive 列表接口报错：{}",
            v["message"].as_str().unwrap_or("")
        ));
    }
    let list = v["list"].as_array().cloned().unwrap_or_default();
    let has_more = v["page"]["lastPage"].as_u64().unwrap_or(1) > v["page"]["page"].as_u64().unwrap_or(1);
    Ok((list, has_more))
}

fn room_from_item(it: &Value) -> Room {
    let uid = it["userId"].as_str().unwrap_or("");
    let cat = it["category"].as_str().unwrap_or("");
    let cover = it["thumbUrl"]
        .as_str()
        .or_else(|| it["ivsThumbnail"].as_str())
        .unwrap_or("");
    Room {
        platform: "pandalive".into(),
        room_id: uid.to_string(),
        title: it["title"].as_str().unwrap_or("").to_string(),
        streamer: it["userNick"].as_str().unwrap_or(uid).to_string(),
        cover: cover.to_string(),
        area: cat_name(cat),
        online: fmt_cnt(it["user"].as_i64()),
        live: it["isLive"].as_bool().unwrap_or(true),
        replay: false,
        avatar: it["userImg"].as_str().unwrap_or("").to_string(),
    }
}

/// 直播列表。category 是 `ind/talk/music/etc/adt` 或 `all`。
/// 服务端不支持按分区过滤：非 all 时把列表翻完在本地筛。
pub async fn rooms(category: &str, page: u32) -> Result<RoomList, String> {
    let cat = category.trim();
    let page = page.max(1);
    let want_all = cat.is_empty() || cat == "all";

    let items: Vec<Value> = if want_all {
        let (list, has_more) = fetch_page((page - 1) * PAGE_SIZE).await?;
        return Ok(RoomList {
            rooms: list.iter().map(room_from_item).collect(),
            page,
            has_more,
        });
    } else {
        let mut all = Vec::new();
        let mut offset = 0;
        for _ in 0..MAX_PAGES {
            let (list, has_more) = fetch_page(offset).await?;
            let n = list.len() as u32;
            all.extend(list.into_iter().filter(|it| it["category"].as_str() == Some(cat)));
            offset += PAGE_SIZE;
            if !has_more || n == 0 {
                break;
            }
        }
        all
    };

    let start = ((page - 1) * PAGE_SIZE) as usize;
    let rooms: Vec<Room> = items
        .iter()
        .skip(start)
        .take(PAGE_SIZE as usize)
        .map(room_from_item)
        .collect();
    Ok(RoomList {
        rooms,
        page,
        has_more: start + (PAGE_SIZE as usize) < items.len(),
    })
}

/// 站点搜索接口没找到，先返回空列表（前端提示「没有结果」）。
pub async fn search(_keyword: &str, page: u32) -> Result<RoomList, String> {
    Ok(RoomList {
        rooms: vec![],
        page,
        has_more: false,
    })
}

/// 调 `v1/live/play`。成功返回响应 JSON；接口失败（4xx 带 errorData）也把 JSON 返回给上层按 code 处理。
async fn play_call(uid: &str) -> Result<Value, String> {
    let c = net::via_proxy();
    let r = c
        .post(format!("{API}/v1/live/play"))
        .header("Referer", format!("https://www.pandalive.co.kr/play/{uid}"))
        .header("Origin", "https://www.pandalive.co.kr")
        .form(&[("action", "watch"), ("userId", uid), ("password", "")])
        .send()
        .await
        .map_err(|e| format!("PandaLive 请求失败（请检查代理设置）：{e}"))?;
    r.json::<Value>().await.map_err(|e| e.to_string())
}

fn err_text(code: &str, msg: &str) -> String {
    match code {
        "needAdult" => "该直播间需要成人认证（已登录的成人账号），暂不支持".into(),
        "needLogin" => "该直播间需要登录后才能观看".into(),
        "needPw" => "该直播间有密码保护".into(),
        "wrongPw" => "直播间密码错误".into(),
        "needCoinPurchase" => "该直播间需要购买硬币才能观看".into(),
        "needUnlimitItem" => "该直播间需要购买门票才能观看".into(),
        _ => format!("PandaLive 接口报错：{code} {msg}"),
    }
}

pub async fn room_detail(room_id: &str) -> Result<RoomDetail, String> {
    let uid = clean(room_id);
    if uid.is_empty() {
        return Err("请填写 PandaLive 主播 ID".into());
    }
    let v = play_call(&uid).await?;

    let ok = v["result"].as_bool().unwrap_or(false);
    let media = &v["media"];
    let is_live = ok && media["isLive"].as_bool().unwrap_or(false);

    if is_live {
        if media["isPw"].as_bool().unwrap_or(false) {
            return Err(err_text("needPw", ""));
        }
        let mut plays = Vec::new();
        for p in v["PlayList"]["hls"].as_array().cloned().unwrap_or_default() {
            let url = p["url"].as_str().unwrap_or("");
            if url.is_empty() {
                continue;
            }
            plays.push(PlayUrl {
                proxy: proxy::wrap(url, hdr(), true),
                url: url.to_string(),
                format: "hls".into(),
                quality: p["name"].as_str().unwrap_or("自动").to_string(),
                qualities: vec![],
            });
        }
        let room = Room {
            platform: "pandalive".into(),
            room_id: uid.clone(),
            title: media["title"].as_str().unwrap_or("").to_string(),
            streamer: media["userNick"].as_str().unwrap_or(&uid).to_string(),
            cover: media["thumbUrl"]
                .as_str()
                .or_else(|| media["ivsThumbnail"].as_str())
                .unwrap_or("")
                .to_string(),
            area: cat_name(media["category"].as_str().unwrap_or("")),
            online: fmt_cnt(media["user"].as_i64()),
            live: true,
            replay: false,
            avatar: media["userImg"].as_str().unwrap_or("").to_string(),
        };
        return Ok(RoomDetail {
            room,
            description: String::new(),
            plays,
        });
    }

    // 失败：看 errorData.code
    let code = v["errorData"]["code"].as_str().unwrap_or("");
    let msg = v["message"].as_str().unwrap_or("");
    if code != "castEnd" && !code.is_empty() {
        return Err(err_text(code, msg));
    }

    // castEnd：未开播或账号不存在。用 member/bj 补一下资料，拿不到就报不存在。
    let c = net::via_proxy();
    let mut bj = Value::Null;
    if let Ok(r) = c
        .post(format!("{API}/v1/member/bj"))
        .header("Referer", REFERER)
        .form(&[("userId", uid.as_str())])
        .send()
        .await
    {
        if let Ok(v) = r.json::<Value>().await {
            bj = v;
        }
    }
    if bj["result"].as_bool() != Some(true) {
        return Err(format!("频道 {uid} 不存在或未开播"));
    }
    let info = &bj["bjInfo"];
    let room = Room {
        platform: "pandalive".into(),
        room_id: uid.clone(),
        title: info["channelTitle"].as_str().unwrap_or("").to_string(),
        streamer: info["nick"].as_str().unwrap_or(&uid).to_string(),
        cover: info["thumbUrl"].as_str().unwrap_or("").to_string(),
        area: String::new(),
        online: String::new(),
        live: false,
        replay: false,
        avatar: info["thumbUrl"].as_str().unwrap_or("").to_string(),
    };
    Ok(RoomDetail {
        room,
        description: info["channelDesc"].as_str().unwrap_or("").to_string(),
        plays: vec![],
    })
}

fn fmt_cnt(n: Option<i64>) -> String {
    match n {
        Some(n) if n >= 10000 => format!("{:.1}万", n as f64 / 10000.0),
        Some(n) => n.to_string(),
        None => String::new(),
    }
}
