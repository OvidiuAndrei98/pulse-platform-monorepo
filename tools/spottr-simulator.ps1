param(
 [ValidateSet('serve','open','run','prepare','start','status','report','stop','cleanup','mark','native','web')][string]$Action='serve',
 [switch]$Lan,
 [switch]$Tunnel,
 [Parameter(ValueFromRemainingArguments=$true)][string[]]$SimulatorArgs
)
$ErrorActionPreference='Stop'
$simulatorRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$simulatorState=Join-Path $simulatorRoot 'api/.tmp/night-simulator'
$simulatorData=Join-Path $simulatorState 'postgres'
if(-not $simulatorData.StartsWith((Join-Path $simulatorRoot 'api/.tmp/'),[StringComparison]::OrdinalIgnoreCase)){throw 'Invalid simulator workspace path'}
New-Item -ItemType Directory -Path $simulatorState -Force | Out-Null
if((Test-Path -LiteralPath $simulatorData) -and (Get-Item -LiteralPath $simulatorData).LinkType){throw 'The simulator PostgreSQL directory must not be a link'}
$simulatorSession=Join-Path $simulatorState 'session.json'
if($Action -eq 'open'){
 if(-not(Test-Path -LiteralPath $simulatorSession)){throw 'Start task simulator first'}
 $session=Get-Content -LiteralPath $simulatorSession -Raw | ConvertFrom-Json
 $identityURL=$session.apiURL.TrimEnd('/') -replace '/api/v1$','/__simulation/identity'
 try{$identity=Invoke-RestMethod -Uri $identityURL -TimeoutSec 5}catch{throw 'The simulator API is not running. Start task simulator before its preview.'}
 if($identity.environment -ne 'spottr-isolated-night-simulator-v1' -or $identity.paymentMode -ne 'isolated-simulator' -or -not $identity.testOnly){throw 'Refusing preview: the API is not the isolated simulator'}
 $consoleUri=[Uri]$session.controlURL
 if($consoleUri.Host -notin @('127.0.0.1','localhost')){throw 'Invalid console origin'}
 Start-Process -FilePath ($session.controlURL+'/unlock?token='+[Uri]::EscapeDataString($session.token)) -WindowStyle Hidden
 exit 0
}
if($Action -in @('native','web')){
 if(-not(Test-Path -LiteralPath $simulatorSession)){throw 'Start task simulator first'}
 $session=Get-Content -LiteralPath $simulatorSession -Raw | ConvertFrom-Json
 $identityURL=$session.apiURL.TrimEnd('/') -replace '/api/v1$','/__simulation/identity'
 try{$identity=Invoke-RestMethod -Uri $identityURL -TimeoutSec 5}catch{throw 'The simulator API is not running. Start task simulator before its preview.'}
 if($identity.environment -ne 'spottr-isolated-night-simulator-v1' -or $identity.paymentMode -ne 'isolated-simulator' -or -not $identity.testOnly){throw 'Refusing preview: the API is not the isolated simulator'}
 $env:EXPO_PUBLIC_API_URL=$session.apiURL
 $env:EXPO_PUBLIC_SPOTTR_SIMULATOR='1'
 $env:NEXT_PUBLIC_API_URL=$session.apiURL
 $env:API_PROXY_TARGET=$session.apiURL
 if($Action -eq 'native'){
  $bridgeBytes=New-Object byte[] 32
  $bridgeRandom=[Security.Cryptography.RandomNumberGenerator]::Create();try{$bridgeRandom.GetBytes($bridgeBytes)}finally{$bridgeRandom.Dispose()}
  $env:EXPO_PUBLIC_SIMULATOR_BRIDGE=([BitConverter]::ToString($bridgeBytes)).Replace('-','').ToLowerInvariant()
  $env:EXPO_NO_REDIRECT_PAGE='1'
  $simulatorPort=8083
  while(Get-NetTCPConnection -State Listen -LocalPort $simulatorPort -ErrorAction SilentlyContinue){$simulatorPort++}
  Write-Host "Dedicated simulator Expo session on $simulatorPort. User ports 8081/8082 remain untouched."
  Push-Location (Join-Path $simulatorRoot 'apps/spottr-native')
  $connectionArgs=@('--lan');if($Tunnel){
   $connectionArgs=@('--tunnel','ngrok')
   # Expo's global-package lookup may miss the ngrok already installed beside
   # mise's Node. Expose existing modules to this child only; do not reinstall
   # tools globally or change the user's persistent PATH/npm configuration.
   $ngrokRoots=@((Join-Path (Split-Path (Get-Command node).Source) 'node_modules'))
   $ngrokRoots+=@(Get-ChildItem -LiteralPath (Join-Path $env:LOCALAPPDATA 'mise/installs/node') -Directory -ErrorAction SilentlyContinue | ForEach-Object {Join-Path $_.FullName 'node_modules'})
   $ngrokRoots=@($ngrokRoots | Where-Object {Test-Path -LiteralPath (Join-Path $_ '@expo/ngrok/package.json')} | Select-Object -Unique)
   if($ngrokRoots.Count -gt 0){$env:NODE_PATH=(@($ngrokRoots)+@($env:NODE_PATH | Where-Object {$_})) -join [IO.Path]::PathSeparator}
   Write-Host 'Explicit tunnel mode: the Expo project and capability-protected test API are reachable through the project URL; the control console stays local.'
  }
  try{& node ../../tools/sync-map-assets.cjs; if($LASTEXITCODE -ne 0){throw 'Map asset setup failed'}; & node node_modules/expo/bin/cli start --go @connectionArgs --port $simulatorPort --no-dev --minify;exit $LASTEXITCODE}finally{Pop-Location}
 }else{
  $env:SPOTTR_SIMULATOR_NEXT='1'
  Push-Location (Join-Path $simulatorRoot 'apps/pulse-app')
  try{& node ../../tools/simulator-next.cjs;exit $LASTEXITCODE}finally{Pop-Location}
 }
}
$goCommand=Get-Command go -ErrorAction SilentlyContinue
if($goCommand){$simulatorGo=$goCommand.Source}else{
 $simulatorGo=Get-ChildItem -LiteralPath (Join-Path $env:LOCALAPPDATA 'mise/installs/go') -Directory -ErrorAction SilentlyContinue | Where-Object {$_.Name -match '^\d+\.\d+\.\d+$'} | Sort-Object {[version]$_.Name} -Descending | ForEach-Object {Join-Path $_.FullName 'bin/go.exe'} | Where-Object {Test-Path -LiteralPath $_} | Select-Object -First 1
}
if(-not $simulatorGo){throw 'Go is required; no Go executable found'}
$simulatorExe=Join-Path $simulatorState 'spottr-simulator.exe'
$pgStarted=$false
$previousPGPassword=$env:PGPASSWORD
Push-Location (Join-Path $simulatorRoot 'api')
try{
 if($Action -ne 'serve'){
  if(-not(Test-Path -LiteralPath $simulatorExe)){throw 'Run task simulator first'}
  & $simulatorExe $Action @SimulatorArgs
  exit $LASTEXITCODE
 }
 foreach($name in @('APP_ENV','ENVIRONMENT','NODE_ENV')){if([Environment]::GetEnvironmentVariable($name) -in @('prod','production')){throw "Simulator refuses production environment $name"}}
 # These changes live only in this task's process/children. Never load .env or
 # pass payment/cloud secrets to the isolated executable.
 foreach($name in @('STRIPE_SECRET_KEY','STRIPE_PUBLISHABLE_KEY','STRIPE_WEBHOOK_SECRET','STRIPE_CONNECT_WEBHOOK_SECRET','AWS_EXECUTION_ENV','S3_BUCKET','GOOGLE_MAPS_API_KEY')){[Environment]::SetEnvironmentVariable($name,$null,'Process')}
 $postgresBin=$env:SPOTTR_PG_BIN
 if(-not $postgresBin){$postgresBin=Get-ChildItem -LiteralPath 'C:/Program Files/PostgreSQL' -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | ForEach-Object {Join-Path $_.FullName 'bin'} | Where-Object {Test-Path -LiteralPath (Join-Path $_ 'pg_ctl.exe')} | Select-Object -First 1}
 if(-not $postgresBin){throw 'Install PostgreSQL locally or set SPOTTR_PG_BIN. The simulator does not connect to staging or download a database automatically.'}
 $databaseFile=Join-Path $simulatorState 'database.json'
 if(-not(Test-Path -LiteralPath $databaseFile)){
  $randomBytes=New-Object byte[] 32
  $randomSource=[Security.Cryptography.RandomNumberGenerator]::Create();try{$randomSource.GetBytes($randomBytes)}finally{$randomSource.Dispose()}
  $databasePassword=([BitConverter]::ToString($randomBytes)).Replace('-','').ToLowerInvariant()
  $databaseURL='postgres://spottr_simulator:'+ $databasePassword+'@127.0.0.1:55437/spottr_simulator?sslmode=disable'
  [IO.File]::WriteAllText($databaseFile,(@{url=$databaseURL;password=$databasePassword}|ConvertTo-Json),(New-Object Text.UTF8Encoding($false)))
 }
 $database=Get-Content -LiteralPath $databaseFile -Raw | ConvertFrom-Json
 $databaseUri=[Uri]$database.url
 if($databaseUri.Host -ne '127.0.0.1' -or $databaseUri.Port -ne 55437 -or $databaseUri.AbsolutePath -ne '/spottr_simulator'){throw 'Invalid dedicated database file'}
 $previousPGPassword=$env:PGPASSWORD
 $env:PGPASSWORD=$database.password
 $passwordFile=Join-Path $simulatorState 'init-password.txt'
 if(-not(Test-Path -LiteralPath (Join-Path $simulatorData 'PG_VERSION'))){
  [IO.File]::WriteAllText($passwordFile,$database.password,(New-Object Text.UTF8Encoding($false)))
  try{& (Join-Path $postgresBin 'initdb.exe') -D $simulatorData -U spottr_simulator --pwfile=$passwordFile --auth-host=scram-sha-256 --auth-local=scram-sha-256 --encoding=UTF8 --no-locale;if($LASTEXITCODE -ne 0){throw 'Could not initialize isolated PostgreSQL'}}finally{Remove-Item -LiteralPath $passwordFile -Force -ErrorAction SilentlyContinue}
 }
 $pgStarted=$false
 $listener=Get-NetTCPConnection -State Listen -LocalPort 55437 -ErrorAction SilentlyContinue
 if(-not $listener){& (Join-Path $postgresBin 'pg_ctl.exe') -D $simulatorData -l (Join-Path $simulatorState 'postgres.log') -o '-p 55437 -h 127.0.0.1' -w start;if($LASTEXITCODE -ne 0){throw 'Could not start isolated PostgreSQL'};$pgStarted=$true}
 $actualData=& (Join-Path $postgresBin 'psql.exe') -h 127.0.0.1 -p 55437 -U spottr_simulator -d postgres -At -c 'SHOW data_directory'
 if($LASTEXITCODE -ne 0 -or [IO.Path]::GetFullPath($actualData.Trim()) -ne [IO.Path]::GetFullPath($simulatorData)){throw 'Port 55437 belongs to another PostgreSQL cluster; it will not be modified'}
 $exists=& (Join-Path $postgresBin 'psql.exe') -h 127.0.0.1 -p 55437 -U spottr_simulator -d postgres -At -c "SELECT 1 FROM pg_database WHERE datname='spottr_simulator'"
 if($exists -ne '1'){
  & (Join-Path $postgresBin 'createdb.exe') -h 127.0.0.1 -p 55437 -U spottr_simulator spottr_simulator
  if($LASTEXITCODE -ne 0){throw 'Could not create dedicated simulator database'}
  & (Join-Path $postgresBin 'psql.exe') -h 127.0.0.1 -p 55437 -U spottr_simulator -d postgres -v ON_ERROR_STOP=1 -c "COMMENT ON DATABASE spottr_simulator IS 'spottr-isolated-night-simulator-v1'"
  if($LASTEXITCODE -ne 0){throw 'Could not identify dedicated database'}
 }
 & $simulatorGo build -o $simulatorExe ./cmd/simulator
 if($LASTEXITCODE -ne 0){throw 'Simulator build failed'}
 $listen='127.0.0.1:8091';$public='http://127.0.0.1:8091'
 if($Lan){
  $address=Get-NetIPAddress -AddressFamily IPv4 | Where-Object {$_.IPAddress -like '192.168.*' -or $_.IPAddress -like '10.*'} | Where-Object {$_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker'} | Select-Object -First 1 -ExpandProperty IPAddress
  if(-not $address){throw 'No private LAN IPv4 found'}
  $listen='0.0.0.0:8091';$public='http://'+$address+':8091'
 }
 & $simulatorExe serve --api-listen $listen --api-public-url $public @SimulatorArgs;exit $LASTEXITCODE
}finally{
 $env:PGPASSWORD=$previousPGPassword
 if($pgStarted){& (Join-Path $postgresBin 'pg_ctl.exe') -D $simulatorData -m fast -w stop}
 Pop-Location
}
