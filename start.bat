@echo off
chcp 65001 > nul
cd /d "%~dp0"

echo Запуск локального сервера на порту 8000...
echo Не закрывайте это окно, пока пользуетесь страницей!
echo.

start "" "http://localhost:8000"
python -m http.server 8000

pause
