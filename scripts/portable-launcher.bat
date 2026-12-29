@echo off
rem JunLive portable launcher.
rem Put WebView2 user data next to the exe so login/settings stay inside the folder.
set "WEBVIEW2_USER_DATA_FOLDER=%~dp0data"
start "" "%~dp0junlive.exe"
