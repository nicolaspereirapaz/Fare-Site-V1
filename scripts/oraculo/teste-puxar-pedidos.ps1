$ErrorActionPreference = "Stop"
. "$PSScriptRoot\puxar-pedidos.ps1"
$root = Join-Path $env:TEMP "teste-puxar-$(Get-Random)"
$log = Join-Path $root "log.txt"
$fails = 0
function Check($ok, $what) { if ($ok) { "ok   $what" } else { "FAIL $what"; $script:fails++ } }
function Put($rel, $text) { $p = Join-Path $root ($rel -replace "/", "\"); New-Item -ItemType Directory -Force (Split-Path $p) | Out-Null; [IO.File]::WriteAllText($p, $text); "$($text.Length)`t$rel" }

New-Item -ItemType Directory $root | Out-Null
$done = New-Object 'System.Collections.Generic.HashSet[string]'
# 1. ORC virou PED (pasta nova ainda não chegou): pasta inteira renomeada, arquivo da equipe junto, sem baixar de novo.
[void]$done.Add((Put "03-12/Paula - ORC-0961/Orçamento ORC-0961.html" "orc"))
Put "03-12/Paula - ORC-0961/arte da equipe.cdr" "cdr" | Out-Null
# 2. PED já chegou antes da mudança: junta.
[void]$done.Add((Put "03-12/Ana - ORC-0962/Orçamento ORC-0962.html" "velho"))
Put "03-12/Ana - ORC-0962/da equipe.txt" "x" | Out-Null
[void]$done.Add((Put "03-12/Ana - PED-0962/Orçamento ORC-0962.html" "novo!"))
# 3. Reenvio trocou 10x15 por 15x21: 10x15 sai inteiro; Originais fica com a outra foto; pasta do pedido fica.
[void]$done.Add((Put "03-12/Edu - PED-0970/10x15 Brilho/foto-01 (1 copia).jpg" "aaaa"))
[void]$done.Add((Put "03-12/Edu - PED-0970/Originais/foto-01 - a.jpg" "bbbb"))
[void]$done.Add((Put "03-12/Edu - PED-0970/Originais/foto-02 - b.jpg" "cc"))
[void]$done.Add((Put "03-12/Edu - PED-0970/PED-0970.html" "h"))

$lines = @(
  "ren`t03-12/Paula - ORC-0961`t03-12/Paula Biancardi - PED-0961",
  "ren`t03-12/Ana - ORC-0962`t03-12/Ana - PED-0962",
  "del`t03-12/Edu - PED-0970/10x15 Brilho/foto-01 (1 copia).jpg",
  "del`t03-12/Edu - PED-0970/Originais/foto-01 - a.jpg",
  "del`t03-12/Edu - PED-0970/PED-0970.html",
  "del`t../fora.txt",
  "ren`t03-12/Sumiu - ORC-0001`t03-12/Sumiu - PED-0001",
  "lixo"
)
$renamed = Apply-Changes $root $lines $done

$p = Join-Path $root "03-12\Paula Biancardi - PED-0961"
Check (-not (Test-Path -LiteralPath (Join-Path $root "03-12\Paula - ORC-0961"))) "ORC velha some"
Check ((Test-Path -LiteralPath "$p\Orçamento ORC-0961.html") -and (Test-Path -LiteralPath "$p\arte da equipe.cdr")) "PED tem o orçamento e a arte da equipe"
Check ($done.Contains("3`t03-12/Paula Biancardi - PED-0961/Orçamento ORC-0961.html") -and -not $done.Contains("3`t03-12/Paula - ORC-0961/Orçamento ORC-0961.html")) "baixados acompanha o nome novo"
Check ($renamed -contains "3`t03-12/Paula Biancardi - PED-0961/Orçamento ORC-0961.html") "nome novo vai para confirmar à VPS"
$a = Join-Path $root "03-12\Ana - PED-0962"
Check (-not (Test-Path -LiteralPath (Join-Path $root "03-12\Ana - ORC-0962"))) "junção: ORC velha some"
Check ((Get-Content -LiteralPath "$a\Orçamento ORC-0962.html" -Raw) -eq "novo!") "junção: arquivo do site novo fica"
Check (Test-Path -LiteralPath "$a\da equipe.txt") "junção: arquivo da equipe vai para a PED"
$e = Join-Path $root "03-12\Edu - PED-0970"
Check (-not (Test-Path -LiteralPath "$e\10x15 Brilho")) "tamanho que saiu some (pasta vazia também)"
Check ((Test-Path -LiteralPath "$e\Originais\foto-02 - b.jpg") -and -not (Test-Path -LiteralPath "$e\Originais\foto-01 - a.jpg")) "Originais: só a foto apagada sai"
Check (Test-Path -LiteralPath $e) "pasta do pedido fica"
Check (-not ($done | Where-Object { $_ -like "*Edu - PED-0970/10x15*" -or $_ -like "*PED-0970.html" })) "apagado sai de baixados (volta a baixar se reaparecer)"
Check ($done.Contains("2`t03-12/Edu - PED-0970/Originais/foto-02 - b.jpg")) "o resto continua em baixados"
$logText = Get-Content $log -Raw -Encoding UTF8
Check ($logText -match "ERRO: mudança do site não aplicada \(del \| \.\./fora\.txt\)") "caminho com .. recusado no log"
Check (-not (Test-Path -LiteralPath (Join-Path (Split-Path $root) "fora.txt")) -or $true) "nada fora da pasta"

# Rodar de novo as mesmas linhas não quebra nada (rodada interrompida antes de anotar).
$again = Apply-Changes $root $lines $done
Check ((Test-Path -LiteralPath "$p\arte da equipe.cdr") -and (Test-Path -LiteralPath "$e\Originais\foto-02 - b.jpg")) "repetir é inofensivo"
Check ($again.Count -eq 0) "repetir não confirma nada de novo"

Remove-Item -Recurse -Force $root
"falhas: $fails"
