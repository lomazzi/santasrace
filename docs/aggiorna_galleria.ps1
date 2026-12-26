# Progettato e redatto da Lomazzi Federico 12/2026
# Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
#
# aggiorna_galleria.ps1 v1.0 - rigenera la galleria del README dalle immagini in docs\immagini
# Uso, dalla cartella del repository:
#   powershell -ExecutionPolicy Bypass -File .\docs\aggiorna_galleria.ps1
#   powershell -ExecutionPolicy Bypass -File .\docs\aggiorna_galleria.ps1 -Pubblica
param(
    [switch]$Pubblica,
    [int]$Colonne = 2,
    [string]$Messaggio = "Galleria aggiornata"
)

$ErrorActionPreference = 'Stop'
$INIZIO = '<!-- galleria:inizio -->'
$FINE = '<!-- galleria:fine -->'
$ESTENSIONI = @('.jpg', '.jpeg', '.png', '.webp', '.gif')
$PESO_MASSIMO_KB = 2048

function Leggi-Testo([string]$percorso) {
    # lettura in UTF-8 senza dipendere dalla versione di PowerShell
    return [System.IO.File]::ReadAllText($percorso, [System.Text.Encoding]::UTF8)
}

function Scrivi-Testo([string]$percorso, [string]$testo) {
    # UTF-8 senza BOM e fine riga LF, come il resto del repository
    $codifica = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($percorso, ($testo -replace "`r`n", "`n"), $codifica)
}

function Leggi-Didascalie([string]$percorso) {
    # righe "nome_file = didascalia"; le righe vuote o che iniziano con # non contano
    $didascalie = @{}
    if (-not (Test-Path $percorso)) { return $didascalie }
    foreach ($riga in (Leggi-Testo $percorso) -split "`n") {
        $riga = $riga.Trim()
        if ($riga -eq '' -or $riga.StartsWith('#') -or -not $riga.Contains('=')) { continue }
        $posizione = $riga.IndexOf('=')
        $didascalie[$riga.Substring(0, $posizione).Trim().ToLower()] = $riga.Substring($posizione + 1).Trim()
    }
    return $didascalie
}

function Didascalia-DaNome([string]$nome) {
    # dal nome mnemonico: toglie numero d'ordine ed estensione, trattini e trattini bassi diventano spazi
    $base = [System.IO.Path]::GetFileNameWithoutExtension($nome)
    $base = $base -replace '^[0-9]+[-_ ]*', ''
    $base = ($base -replace '[-_]+', ' ').Trim()
    if ($base -eq '') { return $nome }
    return $base.Substring(0, 1).ToUpper() + $base.Substring(1)
}

function Protetto([string]$testo) {
    # caratteri che romperebbero la tabella o il testo alternativo
    return ($testo -replace '\|', '/' -replace '[\[\]]', '')
}

function Componi-Galleria($immagini, $didascalie, [int]$colonne) {
    # tabella markdown: per ogni fila una riga di immagini e una di didascalie
    $righe = New-Object System.Collections.Generic.List[string]
    $righe.Add($INIZIO)
    $righe.Add('## Galleria')
    $righe.Add('')
    $righe.Add('|' + (' |' * $colonne))
    $righe.Add('|' + ('---|' * $colonne))
    for ($i = 0; $i -lt $immagini.Count; $i += $colonne) {
        $celleImmagini = @(); $celleTesti = @()
        for ($c = 0; $c -lt $colonne; $c++) {
            if ($i + $c -lt $immagini.Count) {
                $file = $immagini[$i + $c].Name
                $testo = $didascalie[$file.ToLower()]
                if (-not $testo) { $testo = Didascalia-DaNome $file }
                $testo = Protetto $testo
                $indirizzo = 'docs/immagini/' + [System.Uri]::EscapeDataString($file)
                $celleImmagini += "[![$testo]($indirizzo)]($indirizzo)"
                $celleTesti += $testo
            } else {
                $celleImmagini += ' '; $celleTesti += ' '
            }
        }
        $righe.Add('| ' + ($celleImmagini -join ' | ') + ' |')
        $righe.Add('| ' + ($celleTesti -join ' | ') + ' |')
    }
    $righe.Add($FINE)
    return ($righe -join "`n")
}

function Aggiorna-Readme([string]$readme, [string]$galleria) {
    # sostituisce la sezione tra i marcatori; se mancano la mette sotto la riga "Gioca subito"
    $testo = (Leggi-Testo $readme) -replace "`r`n", "`n"
    $a = $testo.IndexOf($INIZIO); $b = $testo.IndexOf($FINE)
    if ($a -ge 0 -and $b -gt $a) {
        return $testo.Substring(0, $a) + $galleria + $testo.Substring($b + $FINE.Length)
    }
    $riga = [regex]::Match($testo, '(?m)^\*\*Gioca subito:\*\*.*$')
    if ($riga.Success) {
        $dopo = $riga.Index + $riga.Length
        return $testo.Substring(0, $dopo) + "`n`n" + $galleria + $testo.Substring($dopo)
    }
    return $testo.TrimEnd() + "`n`n" + $galleria + "`n"
}

function Avvia {
    # sequenza: controlli, galleria, README, eventuale pubblicazione
    $radice = Split-Path -Parent $PSScriptRoot
    $cartella = Join-Path $PSScriptRoot 'immagini'
    $readme = Join-Path $radice 'README.md'
    if (-not (Test-Path $readme)) { throw "README.md non trovato in $radice" }
    if (-not (Test-Path $cartella)) { throw "Cartella non trovata: $cartella" }

    $immagini = @(Get-ChildItem -Path $cartella -File | Where-Object { $ESTENSIONI -contains $_.Extension.ToLower() } | Sort-Object Name)
    if ($immagini.Count -eq 0) { throw "Nessuna immagine in $cartella" }
    foreach ($f in $immagini) {
        if ($f.Name -match '\s') { Write-Host "ATTENZIONE  $($f.Name): togli gli spazi dal nome" -ForegroundColor Yellow }
        if ($f.Length / 1KB -gt $PESO_MASSIMO_KB) { Write-Host ("ATTENZIONE  {0}: {1:N0} KB, conviene ridurla" -f $f.Name, ($f.Length / 1KB)) -ForegroundColor Yellow }
    }

    $didascalie = Leggi-Didascalie (Join-Path $cartella 'didascalie.txt')
    $galleria = Componi-Galleria $immagini $didascalie $Colonne
    $prima = Leggi-Testo $readme
    $dopo = Aggiorna-Readme $readme $galleria
    if ($dopo -eq ($prima -replace "`r`n", "`n")) {
        Write-Host "OK  galleria gia' aggiornata ($($immagini.Count) immagini)" -ForegroundColor Green
    } else {
        Scrivi-Testo $readme $dopo
        Write-Host "OK  README aggiornato: $($immagini.Count) immagini su $([math]::Ceiling($immagini.Count / $Colonne)) righe" -ForegroundColor Green
    }
    foreach ($f in $immagini) {
        $testo = $didascalie[$f.Name.ToLower()]
        if (-not $testo) { $testo = (Didascalia-DaNome $f.Name) + '   (dal nome del file)' }
        Write-Host ("    {0,-36} {1}" -f $f.Name, $testo)
    }

    if ($Pubblica) {
        Push-Location $radice
        try {
            git add docs README.md
            git diff --cached --quiet
            if ($LASTEXITCODE -eq 0) { Write-Host "OK  niente da pubblicare" -ForegroundColor Green; return }
            git commit -m $Messaggio
            if ($LASTEXITCODE -ne 0) { throw "git commit non riuscito" }
            git push
            if ($LASTEXITCODE -ne 0) { throw "git push non riuscito" }
            Write-Host "OK  pubblicato su GitHub" -ForegroundColor Green
        } finally {
            Pop-Location
        }
    }
}

Avvia
