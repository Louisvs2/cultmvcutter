@echo off
rem Installiert CULT MV Cutter als (unsigniertes) CEP-Panel fuer Premiere Pro auf Windows.
set "SRC=%~dp0..\extension"
set "DEST=%APPDATA%\Adobe\CEP\extensions\com.cult.mvcutter"
if exist "%DEST%" rmdir /s /q "%DEST%"
xcopy "%SRC%" "%DEST%\" /e /i /q /y >nul
for %%v in (9 10 11 12) do reg add "HKCU\Software\Adobe\CSXS.%%v" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul
echo Fertig. Premiere neu starten - Fenster ^> Erweiterungen ^> CULT MV Cutter
pause
