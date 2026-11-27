@echo off
chcp 65001 >nul
title Kerykio Learn - Konfigurator Klucza AI
cls
where node >nul 2>nul
if %errorlevel% equ 0 (
    node "%~dp0configureKey.mjs"
) else (
    echo [Brak Node.js w PATH] Otwieram plik .env w Notatniku...
    if not exist "%~dp0.env" copy "%~dp0.env.example" "%~dp0.env" >nul
    notepad "%~dp0.env"
)
