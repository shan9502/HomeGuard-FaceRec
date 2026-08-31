@echo off
title [Nano] Face Recognition System

echo ================================================
echo   [Nano] FACE RECOGNITION SYSTEM
echo ================================================
echo.

:: Check Python
where python >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Python not found. Install Python 3.11.
    pause
    exit /b 1
)

:: Check Node
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js not found. Install Node.js 18+.
    pause
    exit /b 1
)

echo Checking for duplicate backend instances on port 8000...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :8000 ^| findstr LISTENING 2^>nul') do (
    echo Found duplicate backend instance [PID: %%a]. Terminating...
    taskkill /f /pid %%a >nul 2>&1
)

echo [1/4] Starting backend (FastAPI)...
start "Backend - FastAPI" /D "%~dp0backend" cmd /k "(if exist env\Scripts\activate (call env\Scripts\activate) else (call venv\Scripts\activate)) & uvicorn app.main:app --host 0.0.0.0 --port 8000"

echo Waiting for backend to start...
timeout /t 4 /nobreak >nul

echo [2/4] Starting frontend (Vite)...
start "Frontend - Vite" /D "%~dp0frontend" cmd /k "npm run dev"

echo.
echo ================================================
echo   System starting...
echo.
echo   Backend API:  http://localhost:8000
echo   API Docs:     http://localhost:8000/docs
echo   Frontend:     http://localhost:5173
echo ================================================
echo.

timeout /t 5 /nobreak >nul

echo [3/4] Opening browser...
start http://localhost:5173

echo.
echo [DONE] Both services launched.
echo Close this window to keep the services running.
pause
