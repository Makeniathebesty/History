@echo off
setlocal EnableDelayedExpansion

:: ================================================================
' Скрипт синхронизации статистики гачи Silver Palace
' Вызывается из Streamer.bot после каждой крутки
' ================================================================

:: --- Настройки ---
set "REPO_DIR=D:\TwitchGacha\SilverPalace\History"
set "LOCK_FILE=%REPO_DIR%\data\.git-sync.lock"
set "LOG_FILE=%REPO_DIR%\data\.git-sync.log"

:: --- Защита от одновременного запуска (lock-файл) ---
if exist "%LOCK_FILE%" (
    echo [%date% %time%] СИНХРОНИЗАЦИЯ: уже запущен другой процесс, выход. >> "%LOG_FILE%"
    exit /b 0
)

:: Создаём lock-файл (помечаем, что процесс занят)
echo %date% %time% > "%LOCK_FILE%"

set "EXIT_CODE=0"

:: --- Переход в папку репозитория ---
cd /d "%REPO_DIR%" || (
    echo [%date% %time%] ОШИБКА: не удалось перейти в %REPO_DIR% >> "%LOG_FILE%"
    del "%LOCK_FILE%" 2>nul
    exit /b 1
)

:: --- Git add ---
echo [%date% %time%] git add data/players.json >> "%LOG_FILE%"
git add data/players.json >> "%LOG_FILE%" 2>&1

:: --- Git commit ---
echo [%date% %time%] git commit -m "update stats" >> "%LOG_FILE%"
git commit -m "update stats" >> "%LOG_FILE%" 2>&1
if %errorlevel% equ 0 (
    echo [%date% %time%] коммит выполнен успешно >> "%LOG_FILE%"
    
    :: --- Git push (только если коммит прошёл) ---
    echo [%date% %time%] git push >> "%LOG_FILE%"
    git push >> "%LOG_FILE%" 2>&1
    if %errorlevel% neq 0 (
        echo [%date% %time%] ОШИБКА: git push не удался >> "%LOG_FILE%"
        set EXIT_CODE=1
    ) else (
        echo [%date% %time%]push выполнен успешно >> "%LOG_FILE%"
    )
) else (
    echo [%date% %time%] коммит пропущен (нет изменений или ошибка коммита) >> "%LOG_FILE%"
)

:: --- Освобождение lock-файла ---
del "%LOCK_FILE%" 2>nul
exit /b %EXIT_CODE%
