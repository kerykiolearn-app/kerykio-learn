@echo off
setlocal
cd /d "%~dp0"
title Kerykio Learn

echo =====================================================================
echo                         Kerykio Learn
echo                   Inteligentny Asystent AI
echo =====================================================================
echo.
echo [1/3] Katalog projektu: "%~dp0"

:: Sprawdzenie Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo.
    echo [BLAD] Nie znaleziono Node.js w systemie!
    echo Aby uruchomic aplikacje, wymagany jest Node.js (https://nodejs.org).
    echo Pobierz wersje LTS, zainstaluj i uruchom ten plik ponownie.
    echo.
    pause
    exit /b 1
)

:: Sprawdzenie folderu node_modules
if not exist "node_modules\" (
    echo [2/3] Instalacja pakietow (npm install)... Moze to potrwac chwile...
    call npm install
    if %errorlevel% neq 0 (
        echo.
        echo [BLAD] Wystapil problem podczas instalacji pakietow npm.
        pause
        exit /b 1
    )
) else (
    echo [2/3] Pakiety zaleznosci sa gotowe.
)

echo [3/3] Uruchamianie serwera i otwieranie przegladarki...
echo.
echo Adres aplikacji: https://localhost:5173
echo.
echo =====================================================================
echo   Aplikacja dziala! Mozesz zminimalizowac to okno w tle.
echo   Aby zamknac aplikacje, wcisnij Ctrl + C lub zamknij to okno.
echo =====================================================================
echo.

:: Uruchomienie serwera deweloperskiego z automatycznym otwarciem przegladarki
call npx vite --open --host

if %errorlevel% neq 0 (
    echo.
    echo [BLAD] Serwer zostal przerwany lub napotkal problem.
    pause
)
