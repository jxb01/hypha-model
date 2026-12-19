@echo off
chcp 65001 >nul
node "%~dp0start.mjs" %*
if errorlevel 1 pause