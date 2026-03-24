@echo off
:: NeoTab Audio Host Installer
:: Run this as Administrator to register the native messaging host

echo ========================================
echo  NeoTab Audio Host Installer
echo ========================================
echo.

:: Install Python dependencies
echo Installing Python dependencies...
pip install -r "%~dp0requirements.txt"
echo.

:: Get the full path to the manifest
set MANIFEST_PATH=%~dp0com.neotab.audio.json

:: Update the manifest with the full path to the batch file
set BAT_PATH=%~dp0neotab_audio_host.bat

:: Write the registry key
echo Registering native messaging host...
reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.neotab.audio" /ve /t REG_SZ /d "%MANIFEST_PATH%" /f

if %errorlevel% equ 0 (
    echo.
    echo ========================================
    echo  Installation successful!
    echo ========================================
    echo.
    echo IMPORTANT: You need to update the manifest file with your extension ID.
    echo.
    echo 1. Open chrome://extensions in Chrome
    echo 2. Find "NeoTab" and copy the extension ID
    echo 3. Open: %MANIFEST_PATH%
    echo 4. Add your extension ID to "allowed_origins":
    echo    "allowed_origins": ["chrome-extension://YOUR_EXTENSION_ID/"]
    echo.
    echo Then reload the extension.
) else (
    echo.
    echo Installation failed. Try running as Administrator.
)

echo.
pause
