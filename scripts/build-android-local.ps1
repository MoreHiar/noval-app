param(
  [switch]$UseTencentMirror,
  [string]$JavaHome = $env:JAVA_HOME,
  [string]$AndroidHome = $env:ANDROID_HOME,
  [string]$GradleUserHome = $env:GRADLE_USER_HOME,
  [string]$Architectures = 'arm64-v8a,x86_64'
)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path $PSScriptRoot -Parent
if (-not $JavaHome -or -not (Test-Path (Join-Path $JavaHome 'bin/java.exe'))) { throw 'Set JAVA_HOME to an installed JDK 17 or newer.' }
if (-not $AndroidHome -or -not (Test-Path $AndroidHome)) { throw 'Set ANDROID_HOME to an installed Android SDK.' }
$previousMirror = $env:NOVAL_GRADLE_MIRROR
$previousPath = $env:PATH
$previousJava = $env:JAVA_HOME
$previousAndroid = $env:ANDROID_HOME
$previousGradle = $env:GRADLE_USER_HOME
try {
  $env:JAVA_HOME = $JavaHome
  $env:ANDROID_HOME = $AndroidHome
  $env:PATH = "$JavaHome\bin;$env:PATH"
  if ($GradleUserHome) { $env:GRADLE_USER_HOME = $GradleUserHome }
  $env:NOVAL_GRADLE_MIRROR = if ($UseTencentMirror) { 'tencent' } else { '' }
  Push-Location $taskRoot
  try {
    & npx.cmd expo prebuild --platform android --no-install
    if ($LASTEXITCODE -ne 0) { throw 'Expo prebuild failed.' }
    Push-Location (Join-Path $taskRoot 'android')
    try {
      & .\gradlew.bat assembleRelease "-PreactNativeArchitectures=$Architectures" --build-cache
      if ($LASTEXITCODE -ne 0) { throw 'Android build failed.' }
    } finally { Pop-Location }
    Write-Host 'APK: android/app/build/outputs/apk/release/app-release.apk'
    Write-Host 'Personal testing only: configure your own release signing before distribution.'
  } finally { Pop-Location }
} finally {
  $env:NOVAL_GRADLE_MIRROR = $previousMirror
  $env:PATH = $previousPath
  $env:JAVA_HOME = $previousJava
  $env:ANDROID_HOME = $previousAndroid
  $env:GRADLE_USER_HOME = $previousGradle
}
