"""Il lettore dello schermo: legge la vendita aperta in Winfarm.

Una sola copia della logica, usata da due programmi che devono vedere la stessa
cosa:

- lo script .ps1 completo (winfarm_tray.py inserisce queste funzioni nel suo
  template con @@FUNZIONI_LETTURA@@);
- il lettore autonomo che l'eseguibile Windows scarica da
  /api/integrations/winfarm/lettore e fa girare al posto di Ctrl+C.

Perche' non riscriverlo in Go: l'accessibilita' di Windows e il riconoscimento
del testo di sistema non sono nella libreria standard di Go, quindi sarebbero un
secondo programma da tenere allineato a mano. Cosi' invece la lettura migliora
in un punto solo e vale sia per lo script sia per l'eseguibile.

Il lettore non decide niente: raccoglie i testi che Windows espone (controlli) e
le parole lette dallo schermo (parole, con la loro posizione) e le manda al
server, dove vivono le regole di riconoscimento.
"""

# Funzioni PowerShell condivise: finestra di Winfarm, accessibilita' e parole
# lette dallo schermo con il riconoscimento del testo di Windows 10/11.
FUNZIONI_LETTURA = r'''function Leggi-Finestre {
    <#
      Tutte le finestre di Winfarm, dalla piu' probabile alla meno.

      Non si sceglie qui, e non si sceglie con un confronto esatto: il 3/12 la
      scelta automatica ha preso una finestra da 78 controlli senza cliente ne'
      totale (la vendita era in un'altra), e il programma ha detto "vendita non
      riconosciuta". Quindi: l'elenco completo, in ordine, e la decisione a chi
      sa leggere i testi - il server. La prima della lista resta quella con
      "Vendita Aperta" (confronto tollerante: maiuscole, spazi) e piu' testi.
    #>
    $radice = [System.Windows.Automation.AutomationElement]::RootElement
    $elenco = @()
    foreach ($proc in (Get-Process | Where-Object {
                $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -match 'win\s*farm' })) {
        $condizione = New-Object System.Windows.Automation.PropertyCondition(
            [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $proc.Id)
        $finestra = $radice.FindFirst([System.Windows.Automation.TreeScope]::Children, $condizione)
        if (-not $finestra) { continue }
        $testi = New-Object System.Collections.Generic.List[string]
        try {
            $nodi = $finestra.FindAll([System.Windows.Automation.TreeScope]::Descendants,
                [System.Windows.Automation.Condition]::TrueCondition)
            foreach ($nodo in $nodi) {
                try { if ($nodo.Current.Name) { $testi.Add($nodo.Current.Name) } } catch { }
            }
        } catch { }
        $rettangolo = $null
        try { $rettangolo = $finestra.Current.BoundingRectangle } catch { }
        $vendita = @($testi | Where-Object { $_ -match '^\s*vendita\s+aperta\s*$' }).Count -gt 0
        $elenco += [pscustomobject]@{
            Titolo = $proc.MainWindowTitle
            Pid = $proc.Id
            Testi = $testi
            Rettangolo = $rettangolo
            Vendita = $vendita
        }
    }
    if (-not $elenco) { return $null }
    return @($elenco | Sort-Object -Property @{ Expression = { $_.Vendita }; Descending = $true },
                                            @{ Expression = { $_.Testi.Count }; Descending = $true })
}

function Leggi-Vendita {
    <#
      I testi della finestra di vendita: la prima della lista di Leggi-Finestre.
      Restituisce $null se Winfarm non e' aperto.
    #>
    $finestre = @(Leggi-Finestre)
    if ($finestre.Count -eq 0 -or -not $finestre[0]) { return $null }
    $scelta = $finestre[0]
    $script:rettangoloVendita = $scelta.Rettangolo
    return $scelta.Testi
}

function Attendi-WinRT($operazione, [Type]$tipo) {
    $metodo = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
    $compito = $metodo.MakeGenericMethod($tipo).Invoke($null, @($operazione))
    if (-not $compito.Wait(8000)) { throw 'Lettura dello schermo troppo lenta' }
    return $compito.Result
}

function Leggi-Parole {
    <#
      I nomi dei prodotti stanno in una griglia che Winfarm disegna da se' e
      che Windows non sa leggere come testo. Qui si fotografa la finestra della
      vendita e la si fa leggere al riconoscimento del testo di Windows 10/11
      (gia' nel sistema, niente da installare). Al server vanno le parole con
      la loro posizione: e' lui a capire quali sono i prodotti.
      Se qualcosa non va non si blocca niente: la scheda si apre senza prodotti.
    #>
    $parole = New-Object System.Collections.Generic.List[object]
    try {
        $r = $script:rettangoloVendita
        if (-not $r -or $r.Width -lt 200 -or $r.Height -lt 200) { return $parole }
        Add-Type -AssemblyName System.Runtime.WindowsRuntime
        $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
        $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
        $null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
        $motore = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
        if (-not $motore) { Scrivi-Log 'Prodotti non letti: riconoscimento del testo non disponibile'; return $parole }
        $immagine = New-Object System.Drawing.Bitmap ([int]$r.Width), ([int]$r.Height)
        $grafica = [System.Drawing.Graphics]::FromImage($immagine)
        $grafica.CopyFromScreen([int]$r.Left, [int]$r.Top, 0, 0, $immagine.Size)
        $grafica.Dispose()
        $memoria = New-Object System.IO.MemoryStream
        $immagine.Save($memoria, [System.Drawing.Imaging.ImageFormat]::Bmp)
        $immagine.Dispose()
        $memoria.Position = 0
        $flusso = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memoria)
        $decodifica = Attendi-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($flusso)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bitmap = Attendi-WinRT ($decodifica.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $esito = Attendi-WinRT ($motore.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        foreach ($riga in $esito.Lines) {
            foreach ($parola in $riga.Words) {
                $b = $parola.BoundingRect
                $parole.Add(@{ t = $parola.Text; x = [int]$b.X; y = [int]$b.Y; w = [int]$b.Width; h = [int]$b.Height })
            }
        }
        Scrivi-Log ('Parole lette dallo schermo: ' + $parole.Count)
    } catch {
        Scrivi-Log ('Prodotti non letti: ' + $_.Exception.Message)
    }
    return $parole
}
'''

# Programma autonomo: nessuna icona, nessun tasto, nessuna configurazione.
# Scrive un JSON con quello che ha visto e termina. Lo lancia l'eseguibile.
SCRIPT_LETTORE = r'''param(
    [Parameter(Mandatory = $true)][string]$OutFile,
    [int]$Indice = -1,
    [switch]$SoloControlli
)
# pharmatrack-lettore.ps1  --  legge la vendita aperta in Winfarm
# Generato da PharmaTrack: non serve modificarlo, si riscarica da solo.
#
# Scrive in -OutFile un JSON: { ok, motivo, controlli, parole, candidati, scelta }
# "controlli" sono i testi che Windows espone all'accessibilita', "parole" sono
# le parole lette dallo schermo con la loro posizione (i prodotti stanno in una
# griglia che Windows non sa leggere come testo).

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

$script:rettangoloVendita = $null
$script:percorsoLog = Join-Path $env:TEMP 'pharmatrack-lettore.log'

function Scrivi-Log($testo) {
    try {
        ((Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '  ' + $testo) |
            Out-File -FilePath $script:percorsoLog -Append -Encoding UTF8
    } catch { }
}

@@FUNZIONI@@

$controlli = @()
$parole = @()
$motivo = ''
$candidati = @()
$scelta = $null
try {
    $finestre = @(Leggi-Finestre)
    if ($finestre.Count -eq 0 -or -not $finestre[0]) {
        $motivo = 'Winfarm non trovato: apri la schermata di vendita e riprova.'
    } else {
        foreach ($f in $finestre) {
            $candidati += [pscustomobject]@{
                titolo = $f.Titolo
                pid = $f.Pid
                vendita = [bool]$f.Vendita
                controlli = $f.Testi.Count
            }
        }
        # -Indice sceglie una finestra precisa: l'eseguibile prova la prima e,
        # se il server non ci capisce niente, le altre.
        if ($Indice -ge 0 -and $Indice -lt $finestre.Count) { $scelta = $finestre[$Indice] }
        else { $scelta = $finestre[0] }
        $script:rettangoloVendita = $scelta.Rettangolo
        $controlli = @($scelta.Testi)
        if ($controlli.Count -gt 0 -and -not $SoloControlli) {
            $parole = @(Leggi-Parole)
        }
    }
} catch {
    $motivo = 'Lettura non riuscita: ' + $_.Exception.Message
    Scrivi-Log $motivo
}

$esito = [pscustomobject]@{
    ok = ($controlli.Count -gt 0)
    motivo = $motivo
    controlli = $controlli
    parole = $parole
    candidati = $candidati
    scelta = $(if ($scelta) { [pscustomobject]@{ titolo = $scelta.Titolo; pid = $scelta.Pid; vendita = [bool]$scelta.Vendita } } else { $null })
}
$json = $esito | ConvertTo-Json -Depth 5 -Compress
[System.IO.File]::WriteAllText($OutFile, $json, (New-Object System.Text.UTF8Encoding($false)))
'''


def script_lettore() -> str:
    """Il lettore pronto da servire, con le funzioni condivise dentro."""
    return SCRIPT_LETTORE.replace("@@FUNZIONI@@", FUNZIONI_LETTURA)
