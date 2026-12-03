# Copia os pedidos do site (Azure, /srv/fare/pedidos) para D:\Digital, a pasta da equipe.
# Tarefa "FareFoto Pedidos" (SYSTEM, funciona com a tela bloqueada) a cada minuto; cada rodada confere a cada 5 s por ~50 s.
# Só baixa arquivos novos ou com tamanho diferente. Só apaga ou renomeia o que o próprio site apagou ou renomeou
# (fare-sync-serve changes): orçamento que virou pedido renomeia a mesma pasta (com o que a equipe pôs nela) e o
# reenvio das fotos tira o tamanho que saiu. O resto da equipe nunca é tocado.
$ErrorActionPreference = "Stop"
$dir = "C:\FareFoto\sync"
$dest = "D:\Digital"
$log = "C:\FareFoto\logs\pedidos-sync.log"
$ssh = "C:\Windows\System32\OpenSSH\ssh.exe"
$remote = "fare-sync@IP-DA-VPS"
$opts = @("-p", "63214", "-i", "$dir\id_ed25519", "-o", "UserKnownHostsFile=$dir\known_hosts", "-o", "StrictHostKeyChecking=yes", "-o", "BatchMode=yes", "-o", "ConnectTimeout=20")
function Log($text) { Add-Content -Path $log -Value "$(Get-Date -Format s) $text" -Encoding UTF8 }
# ssh direto, com entrada e saída em arquivo: por cmd ou capturado pelo PowerShell, o ssh do Windows trava.
function Ssh($command, $inFile, $outFile) {
  if ($inFile -eq "NUL") { $inFile = "$dir\vazio.txt"; Set-Content $inFile "" -NoNewline }
  $p = Start-Process -FilePath $ssh -ArgumentList ($opts + @($remote, $command)) -RedirectStandardInput $inFile `
    -RedirectStandardOutput $outFile -RedirectStandardError "$dir\ssh-erro.txt" -NoNewWindow -PassThru
  $null = $p.Handle  # sem isso o PowerShell 5.1 não entrega o ExitCode
  if (-not $p.WaitForExit(600000)) { $p.Kill(); throw "ssh $command passou de 10 min" }
  if ($p.ExitCode -ne 0) { throw "ssh $command falhou ($($p.ExitCode)): $(Get-Content "$dir\ssh-erro.txt" -Raw)" }
}

# Caminho do site ("dia/pasta/...") com pelo menos `$depth` partes, sem "..": senão $null.
function Local-Path($root, $rel, $depth) {
  $parts = @($rel -split "/")
  if ($parts.Count -lt $depth -or ($parts | Where-Object { $_ -eq "" -or $_ -eq "." -or $_ -eq ".." })) { return $null }
  Join-Path $root ($parts -join "\")
}

<#
  Repete no D:\Digital ($root) as mudanças do site, na ordem:
    ren<TAB>de<TAB>para : pasta renomeada. Move a pasta inteira (arquivos da equipe vão junto). Se a nova já chegou,
                          junta: o que só existe na velha vai para a nova; cópia velha de arquivo do site sai.
    del<TAB>arquivo     : arquivo apagado no site (reenvio das fotos). Apaga e tira as subpastas que ficaram vazias.
  $done ("tamanho<TAB>caminho" do que já baixou) acompanha: renomeado não baixa de novo; apagado pode voltar a baixar.
  Erro numa mudança vai para o log e não para as outras. Devolve as entradas novas de $done (caminho renomeado),
  para confirmar à VPS (senão ela nunca apaga esses arquivos).
#>
function Apply-Changes($root, $lines, $done) {
  $renamed = New-Object System.Collections.Generic.List[string]
  $byRel = $null
  foreach ($line in $lines) {
    $parts = @($line -split "`t")
    try {
      if ($parts[0] -eq "ren" -and $parts.Count -eq 3) {
        $src, $dst = $parts[1], $parts[2]
        $from = Local-Path $root $src 2; $to = Local-Path $root $dst 2
        if (-not $from -or -not $to) { throw "caminho inválido" }
        if (Test-Path -LiteralPath $from) {
          if (-not (Test-Path -LiteralPath $to)) {
            New-Item -ItemType Directory -Force -Path (Split-Path $to) | Out-Null
            Move-Item -LiteralPath $from -Destination $to
          } else {
            foreach ($child in @(Get-ChildItem -LiteralPath $from -Force)) {
              $target = Join-Path $to $child.Name
              if (-not (Test-Path -LiteralPath $target)) { Move-Item -LiteralPath $child.FullName -Destination $target }
              elseif (-not $child.PSIsContainer -and $done.Contains("$($child.Length)`t$src/$($child.Name)")) { Remove-Item -LiteralPath $child.FullName -Force }
            }
            if (-not @(Get-ChildItem -LiteralPath $from -Force).Count) { Remove-Item -LiteralPath $from -Force }
          }
          Log "pasta renomeada no site: $src -> $dst"
        }
        foreach ($key in @($done | Where-Object { ($_ -split "`t", 2)[1].StartsWith("$src/") })) {
          $size, $rel = $key -split "`t", 2
          [void]$done.Remove($key)
          $new = "$size`t$dst/$($rel.Substring($src.Length + 1))"
          if ($done.Add($new)) { $renamed.Add($new) }
        }
        $byRel = $null
      } elseif ($parts[0] -eq "del" -and $parts.Count -eq 2) {
        $rel = $parts[1]
        $file = Local-Path $root $rel 3
        if (-not $file) { throw "caminho inválido" }
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file -Force }
        # Sobe tirando as subpastas que ficaram vazias (a pasta do pedido fica).
        $segments = @($rel -split "/")
        for ($i = $segments.Count - 2; $i -ge 2; $i--) {
          $folder = Join-Path $root ($segments[0..$i] -join "\")
          if ((Test-Path -LiteralPath $folder) -and -not @(Get-ChildItem -LiteralPath $folder -Force).Count) { Remove-Item -LiteralPath $folder -Force } else { break }
        }
        if ($null -eq $byRel) {
          $byRel = @{}
          foreach ($key in $done) { $k = ($key -split "`t", 2)[1]; if (-not $byRel.ContainsKey($k)) { $byRel[$k] = New-Object System.Collections.Generic.List[string] }; $byRel[$k].Add($key) }
        }
        if ($byRel.ContainsKey($rel)) { foreach ($key in $byRel[$rel]) { [void]$done.Remove($key) }; $byRel.Remove($rel) }
      }
    } catch {
      Log "ERRO: mudança do site não aplicada ($($line -replace "`t", ' | ')): $($_.Exception.Message)"
    }
  }
  , $renamed.ToArray()
}

# Teste (. .\puxar-pedidos.ps1): só carrega as funções.
if ($MyInvocation.InvocationName -eq ".") { return }

$lock = "$dir\rodando.lock"
if ((Test-Path $lock) -and ((Get-Item $lock).LastWriteTime -gt (Get-Date).AddMinutes(-30))) { exit 0 }
Set-Content $lock (Get-Date) -Encoding ascii
try {
  # Pasta nova chega em segundos, não no minuto seguinte. Erro encerra a rodada (1 aviso por minuto no log).
  $until = (Get-Date).AddSeconds(50)
  $stateFile = "$dir\baixados.txt"
  $appliedFile = "$dir\mudancas-aplicadas.txt"
  $utf8 = New-Object Text.UTF8Encoding $false
  do {
    # 0. Confirma para a VPS o que já está gravado no D:\Digital: a VPS só apaga (depois de 3 dias) o que foi confirmado.
    $ackFile = "$dir\confirmar.txt"
    if ((Test-Path $ackFile) -and (Get-Item $ackFile).Length) { Ssh "ack" $ackFile "$dir\ack-saida.txt"; Remove-Item $ackFile }

    # Guarda o que já veio: se a equipe mover ou apagar a pasta depois de imprimir, ela não volta.
    $done = New-Object 'System.Collections.Generic.HashSet[string]'
    if (Test-Path $stateFile) { foreach ($entry in [IO.File]::ReadAllLines($stateFile, [Text.Encoding]::UTF8)) { [void]$done.Add($entry) } }

    # 1. Antes de baixar: o que o site renomeou ou apagou desde a última rodada (contado por linha).
    $applied = 0
    if (Test-Path $appliedFile) { $applied = [int]((Get-Content $appliedFile -Raw).Trim()) }
    Ssh "changes $applied" "NUL" "$dir\mudancas.txt"
    $changes = @([IO.File]::ReadAllLines("$dir\mudancas.txt", [Text.Encoding]::UTF8))
    if ($changes.Count) {
      $renamed = Apply-Changes $dest $changes $done
      [IO.File]::WriteAllLines($stateFile, [string[]]@($done), $utf8)
      if ($renamed.Count) { [IO.File]::AppendAllLines($ackFile, [string[]]$renamed, $utf8) }
      Set-Content $appliedFile ($applied + $changes.Count) -Encoding ascii
    }

    # 2. O que existe no site: "tamanho<TAB>dia/pasta/arquivo". Saída do ssh sempre para arquivo:
    #    capturada direto pelo PowerShell, o ssh do Windows trava.
    Ssh "list" "NUL" "$dir\lista.txt"
    $lines = [IO.File]::ReadAllLines("$dir\lista.txt", [Text.Encoding]::UTF8)
    $files = foreach ($line in $lines) { $size, $rel = $line -split "`t", 2; if ($rel) { [pscustomobject]@{ Size = [int64]$size; Rel = $rel } } }

    # 3. Ainda não baixado (ou mudou de tamanho).
    $need = @($files | Where-Object { -not $done.Contains("$($_.Size)`t$($_.Rel)") })
    if ($need.Count) {
      $list = "$dir\baixar.txt"
      [IO.File]::WriteAllText($list, (($need | ForEach-Object { $_.Rel }) -join "`n") + "`n", $utf8)
      $tarFile = "$dir\baixar.tar"
      Ssh "get" $list $tarFile
      # tar por Start-Process: o erro dele vai para arquivo (redirecionado no PowerShell 5.1 viraria exceção).
      $p = Start-Process -FilePath "$env:SystemRoot\System32\tar.exe" -ArgumentList @("-xf", $tarFile, "-C", $dest) `
        -RedirectStandardError "$dir\tar-erro.txt" -NoNewWindow -PassThru
      $null = $p.Handle
      $p.WaitForExit()
      $missing = @()
      if ($p.ExitCode -ne 0) {
        # Algum arquivo não foi gravado (ex.: emoji no nome, que o tar do Windows 10 não aceita). Anota o pacote
        # mesmo assim: senão toda rodada baixa tudo de novo (em nov/2026 isso gerou ~1,5 TB de tráfego pago no Google).
        # shortcut: arquivo que falhou não é tentado de novo; sai no log como ERRO para buscar à mão.
        $missing = @($need | Where-Object {
          try { (Get-Item -LiteralPath (Join-Path $dest ($_.Rel -replace "/", "\")) -ErrorAction Stop).Length -ne $_.Size } catch { $true }
        })
        $tarErr = (Get-Content "$dir\tar-erro.txt" -Raw -Encoding UTF8) -replace "\s+", " "
        Log "ERRO: tar ($($p.ExitCode)) não gravou $($missing.Count) arquivo(s): $(($missing | ForEach-Object { $_.Rel }) -join ', ') | $tarErr"
      }
      Remove-Item $tarFile -ErrorAction SilentlyContinue
      [IO.File]::AppendAllLines($stateFile, [string[]]($need | ForEach-Object { "$($_.Size)`t$($_.Rel)" }), $utf8)
      # Só confirma o que foi gravado de verdade (o que o tar não gravou continua na VPS para buscar à mão).
      $ok = @($need | Where-Object { $missing -notcontains $_ })
      if ($ok.Count) { [IO.File]::AppendAllLines($ackFile, [string[]]($ok | ForEach-Object { "$($_.Size)`t$($_.Rel)" }), $utf8) }
      Log "baixados $($need.Count) arquivo(s): $((($need | ForEach-Object { ($_.Rel -split '/')[0..1] -join '/' }) | Select-Object -Unique) -join ', ')"
    }
    if ((Get-Date) -lt $until) { Start-Sleep -Seconds 5 }
  } while ((Get-Date) -lt $until)
} catch {
  Log "ERRO: $($_.Exception.Message)"
} finally {
  Remove-Item $lock -ErrorAction SilentlyContinue
}
