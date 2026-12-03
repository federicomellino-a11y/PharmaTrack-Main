//go:build windows

// Command consegna-veloce è il programma per il PC del banco.
//
// Un solo eseguibile, nessun programma da installare prima: sta vicino
// all'orologio con la croce verde, preme un tasto globale mentre Winfarm è
// aperto sulla vendita e la consegna compare in PharmaTrack già compilata.
//
// Come legge la vendita: manda Ctrl+C alla finestra in primo piano e legge gli
// appunti (è il gesto del vecchio bridge, senza AutoHotkey). Il testo va a
// /parse, il riconoscimento sta sul server: se migliora, migliora su tutti i PC
// senza reinstallare niente.
//
// Cosa fa da solo: battito ogni cinque minuti verso PharmaTrack, che gli dice
// anche se c'è una versione nuova da scaricare (l'aggiornamento si applica al
// riavvio successivo, senza toccare niente a mano). Se la farmacia revoca la
// chiave del PC da Integrazioni, il programma lo dice invece di restare muto.
package main

import (
	"embed"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

const versione = 13

//go:embed assets/icona.ico
var risorsaIcona embed.FS

const (
	idPrendi          = 1
	idModulo          = 2
	idTasto           = 3
	idAvvio           = 4
	idLog             = 5
	idUltimaLettura   = 7
	idAggiorna        = 6
	idEsci            = 9
	intervalloBattito = 5 * time.Minute
)

var (
	finestra       uintptr
	icona          uintptr
	configurazione *Configurazione
	cfg            *Configurazione // alias usato da api.go
	messaggioTray  = uint32(wmApp + 1)
	procWndProc    = syscall.NewCallback(finestraMessaggi)
	registrato     bool
	tastoCorrente  string
	statoAvvio     bool
	fileLog        *os.File
	tastoScelto    int
	// venditaInCorso: il tasto globale, se lo si tiene premuto, arriva piu'
	// volte (senza MOD_NOREPEAT Windows lo ripete). Il log del 3/12 mostra 35
	// "copio la selezione" nello stesso secondo e 30 parse falliti: una lettura
	// per volta, e non piu' di una ogni due secondi.
	venditaInCorso atomic.Bool
	ultimaLettura  atomic.Int64
)

// combinazioni provate in ordine: la prima che Windows concede resta quella.
var combinazioni = []string{"Ctrl+Shift+C", "Ctrl+Shift+D", "Ctrl+Alt+C", "Win+C", "Alt+F9"}

func percorsoPerLog() string {
	eseguibile, errore := os.Executable()
	if errore != nil {
		return "percorso sconosciuto"
	}
	return eseguibile
}

func percorsoEseguibile() (string, error) {
	return os.Executable()
}

func nomeComputer() (string, error) {
	return os.Hostname()
}

func scriviLog(modello string, argomenti ...interface{}) {
	if fileLog == nil {
		return
	}
	riga := time.Now().Format("2006-01-02 15:04:05") + "  " + fmt.Sprintf(modello, argomenti...) + "\r\n"
	_, _ = fileLog.WriteString(riga)
	_ = fileLog.Sync()
}

func apriLog() {
	percorso := percorsoLog()
	if file, err := os.OpenFile(percorso, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
		fileLog = file
	}
}

// --- tasto globale ---

func leggiCombinazione(testo string) (uint32, uint32, bool) {
	pezzi := strings.Split(strings.ToUpper(strings.TrimSpace(testo)), "+")
	if len(pezzi) < 2 {
		return 0, 0, false
	}
	var modificatori uint32
	for _, pezzo := range pezzi[:len(pezzi)-1] {
		switch strings.TrimSpace(pezzo) {
		case "CTRL", "CONTROL":
			modificatori |= 0x0002 // MOD_CONTROL
		case "ALT":
			modificatori |= 0x0001 // MOD_ALT
		case "SHIFT", "MAIUSC", "MAIUSCOLO":
			modificatori |= 0x0004 // MOD_SHIFT
		case "WIN", "WINDOWS":
			modificatori |= 0x0008 // MOD_WIN
		default:
			return 0, 0, false
		}
	}
	tasto := strings.TrimSpace(pezzi[len(pezzi)-1])
	var codice uint32
	switch {
	case len(tasto) == 1 && tasto[0] >= 'A' && tasto[0] <= 'Z':
		codice = uint32(tasto[0])
	case len(tasto) == 1 && tasto[0] >= '0' && tasto[0] <= '9':
		codice = uint32(tasto[0])
	case len(tasto) >= 2 && tasto[0] == 'F':
		var numero int
		if _, err := fmt.Sscanf(tasto, "F%d", &numero); err == nil && numero >= 1 && numero <= 24 {
			codice = uint32(0x70 + numero - 1)
		}
	}
	if codice == 0 {
		return 0, 0, false
	}
	return modificatori, codice, true
}

func registraTasto(preferito string) bool {
	coda := append([]string{preferito}, combinazioni...)
	for _, combinazione := range coda {
		modificatori, codice, ok := leggiCombinazione(combinazione)
		if !ok {
			continue
		}
		// 0x4000 = MOD_NOREPEAT: tenendo premuto il tasto Windows non ripete il
		// messaggio a raffica.
		esito, _, _ := procRegisterHotKey.Call(finestra, 1, uintptr(modificatori|0x4000), uintptr(codice))
		if esito != 0 {
			tastoCorrente = combinazione
			registrato = true
			scriviLog("tasto %s attivo", combinazione)
			return true
		}
	}
	scriviLog("nessun tasto disponibile: si usa il doppio clic sull'icona")
	return false
}

// --- menu dell'icona ---

func mostraMenu() {
	menu, _, _ := procCreatePopupMenu.Call()
	if menu == 0 {
		return
	}
	defer procDestroyMenu.Call(menu)
	voce := func(id uintptr, testo string) {
		procAppendMenu.Call(menu, mfString, id, uintptr(unsafe.Pointer(puntatoreUtf16(testo))))
	}
	voce(idPrendi, "Prendi la vendita ora")
	voce(idModulo, "Apri il modulo di consegna veloce")
	procAppendMenu.Call(menu, mfSeparator, 0, 0)
	etichetta := "Tasto: " + tastoCorrente
	if !registrato {
		etichetta = "Tasto: non disponibile"
	}
	voce(idTasto, etichetta+" (cambia…)")
	opzioni := uintptr(mfString)
	if statoAvvio {
		opzioni = mfString | mfChecked
	}
	procAppendMenu.Call(menu, opzioni, idAvvio, uintptr(unsafe.Pointer(puntatoreUtf16("Avvio automatico con Windows"))))
	voce(idAggiorna, "Controlla aggiornamenti")
	voce(idLog, "Apri il registro")
	voce(idUltimaLettura, "Apri l'ultima lettura dello schermo")
	procAppendMenu.Call(menu, mfSeparator, 0, 0)
	voce(idEsci, "Esci")

	var posizione point
	procGetCursorPos.Call(uintptr(unsafe.Pointer(&posizione)))
	procSetForegroundWindow.Call(finestra)
	// TPM_RETURNCMD: la scelta torna qui e NON arriva come WM_COMMAND. Prima
	// veniva solo scritta nel registro ("menu: chiuso con scelta 5") e la voce
	// scelta non faceva niente.
	scelto, _, _ := procTrackPopupMenu.Call(menu, tpmLeftAlign|tpmRightButton|tpmReturnCmd,
		uintptr(posizione.X), uintptr(posizione.Y), 0, finestra, 0)
	procPostMessage.Call(finestra, wmNull, 0, 0)
	scriviLog("menu: chiuso con scelta %d", scelto)
	if scelto != 0 {
		eseguiComando(scelto)
	}
}

// eseguiComando e' l'unico posto dove una voce di menu fa qualcosa: la stessa
// funzione serve sia al menu dell'icona sia a un eventuale WM_COMMAND.
func eseguiComando(comando uintptr) {
	scriviLog("menu: comando %d", comando)
	switch comando {
	case idPrendi:
		go prendiVendita()
	case idModulo:
		apriUrl(strings.TrimRight(configurazione.BaseURL, "/") + "/quick")
	case idTasto:
		cambiaTasto()
	case idAvvio:
		statoAvvio = impostaAvvioAutomatico(!statoAvvio)
		notifica("Avvio automatico", mappaAvvio(statoAvvio), false)
	case idAggiorna:
		go controllaAggiornamento(true)
	case idUltimaLettura:
		if !apriPercorso(percorsoLettura()) {
			apriCartella(percorsoLettura())
			avvisoVisibile("Ultima lettura",
				"Non riesco ad aprire il file.\n\nL'ultima lettura dello schermo e' qui:\n"+percorsoLettura())
		}
	case idLog:
		if !apriPercorso(percorsoLog()) {
			apriCartella(percorsoLog())
			avvisoVisibile("Registro",
				"Non riesco ad aprire il file del registro.\n\nIl registro di Consegna veloce e' qui:\n"+percorsoLog())
		}
	case idEsci:
		procDestroyWindow.Call(finestra)
	}
}

// --- la vendita ---

// prendiVenditaDalloSchermo fa leggere la finestra al lettore PowerShell e
// manda al server quello che ha visto.
//
// Le finestre di Winfarm aperte possono essere piu' di una e la prima non e'
// sempre la vendita: si prova la migliore, e se il server dice che non ci ha
// capito niente si prova la successiva (prima senza riconoscimento del testo,
// che e' la parte lenta, poi con). Torna (nil, 0, motivo) se nessuna funziona.
func prendiVenditaDalloSchermo() (*venditaLetta, int, string) {
	lettoSchermo, err := leggiSchermo(-1, false)
	if err != nil {
		return nil, 0, "Lettura dello schermo non riuscita: " + err.Error()
	}
	for _, finestra := range lettoSchermo.Candidati {
		scriviLog("finestra: %q (pid %d, %d controlli, vendita: %v)",
			finestra.Titolo, finestra.Pid, finestra.Controlli, finestra.Vendita)
	}
	if !lettoSchermo.OK {
		motivo := lettoSchermo.Motivo
		if motivo == "" {
			motivo = "Winfarm non trovato: apri la schermata di vendita e riprova."
		}
		return nil, 0, motivo
	}
	scriviLog("vendita: letti %d controlli e %d parole dallo schermo",
		len(lettoSchermo.Controlli), len(lettoSchermo.Parole))
	letto, stato, motivo := leggiVenditaDaiControlli(lettoSchermo.Controlli, lettoSchermo.Parole)
	if letto != nil {
		if letto.ProdottiTesto != "" {
			scriviLog("vendita: prodotti %q", letto.ProdottiTesto)
		}
		if letto.Utilizzabile {
			return letto, stato, ""
		}
	}
	// Vendita letta a meta' (importo e prodotti, cliente non selezionato in
	// Winfarm): si tiene da parte e si prova comunque un'altra finestra, perche'
	// magari la vendita intera sta in un'altra.
	parziale := letto
	if parziale != nil && !parziale.ClienteDaScegliere {
		parziale = nil
	}
	if parziale != nil {
		scriviLog("vendita: letta senza cliente (importo %v), provo le altre finestre",
			parziale.Campi["importo"])
	}

	// La prima finestra non basta: si provano le altre. Solo testi (veloce);
	// quando una regge, si rilegge quella con anche i prodotti.
	for indice := 1; indice < len(lettoSchermo.Candidati); indice++ {
		scriviLog("vendita: provo la finestra %d", indice)
		prova, errore := leggiSchermo(indice, true)
		if errore != nil || !prova.OK {
			continue
		}
		candidato, _, _ := leggiVenditaDaiControlli(prova.Controlli, nil)
		if candidato == nil {
			continue
		}
		if !candidato.Utilizzabile && !candidato.ClienteDaScegliere {
			continue
		}
		if parziale == nil && candidato.ClienteDaScegliere {
			parziale = candidato
		}
		if !candidato.Utilizzabile {
			continue
		}
		// Trovata: la si rilegge con i prodotti, cosi' la scheda arriva piena.
		completa, erroreCompleto := leggiSchermo(indice, false)
		if erroreCompleto == nil && completa.OK {
			if conProdotti, statoPieno, _ := leggiVenditaDaiControlli(completa.Controlli, completa.Parole); conProdotti != nil && conProdotti.Utilizzabile {
				scriviLog("vendita: riconosciuta dalla finestra %d, prodotti %q", indice, conProdotti.ProdottiTesto)
				return conProdotti, statoPieno, ""
			}
		}
		scriviLog("vendita: riconosciuta dalla finestra %d (senza prodotti)", indice)
		return candidato, 200, ""
	}
	if parziale != nil {
		return parziale, stato, ""
	}
	scriviLog("vendita: nessuna finestra riconosciuta; controlli letti: %s",
		riassuntoControlli(lettoSchermo.Controlli))
	if motivo != "" {
		return nil, stato, motivo
	}
	return nil, stato, ""
}

// riassuntoControlli mette in una riga di registro i testi letti, per capire
// dall'assistenza cosa c'era davvero sulla schermata.
func riassuntoControlli(controlli []string) string {
	const massimo = 60
	pezzi := make([]string, 0, massimo)
	for indice, testo := range controlli {
		if indice >= massimo {
			pezzi = append(pezzi, "...")
			break
		}
		testo = strings.TrimSpace(testo)
		if len([]rune(testo)) > 40 {
			testo = string([]rune(testo)[:40]) + "…"
		}
		if testo != "" {
			pezzi = append(pezzi, testo)
		}
	}
	return strings.Join(pezzi, " | ")
}

func prendiVendita() {
	// Una lettura per volta: se il tasto e' stato premuto due volte, o se il
	// menu e il tasto arrivano insieme, la seconda non fa niente.
	if !venditaInCorso.CompareAndSwap(false, true) {
		scriviLog("vendita: lettura gia' in corso, ignoro")
		return
	}
	defer venditaInCorso.Store(false)
	adesso := time.Now().UnixMilli()
	if precedente := ultimaLettura.Load(); precedente != 0 && adesso-precedente < 2000 {
		scriviLog("vendita: troppo presto (%d ms), ignoro", adesso-precedente)
		return
	}
	ultimaLettura.Store(adesso)
	if configurazione == nil {
		avvisoVisibile("Consegna veloce", "Manca la configurazione: riscarica il programma da Integrazioni.")
		return
	}
	notifica("Consegna veloce", "Leggo la vendita…", false)
	// Si legge lo schermo, come lo script .ps1: in Winfarm non si possono
	// selezionare le righe, quindi Ctrl+C non porta niente (3/12).
	letto, stato, motivo := prendiVenditaDalloSchermo()
	if letto == nil {
		scriviLog("vendita: lettura dallo schermo non riuscita (%s), provo con la selezione", motivo)
		// Ripiego: la vecchia strada, per i gestionali che lasciano selezionare.
		copiaSelezione()
		time.Sleep(450 * time.Millisecond)
		testoVendita := leggiAppunti()
		scriviLog("vendita: appunti %d caratteri", len(testoVendita))
		if len(strings.TrimSpace(testoVendita)) < 8 {
			scriviLog("vendita: appunti vuoti")
			avvisoVisibile("Winfarm non trovato",
				"Apri Winfarm sulla schermata di vendita e riprova.\n\n"+motivo)
			return
		}
		letto, stato, motivo = leggiVendita(testoVendita)
	}
	if motivo != "" {
		scriviLog("parse %d: %s", stato, motivo)
		avvisoVisibile("Consegna veloce", motivo)
		return
	}
	if letto == nil || (!letto.Utilizzabile && !letto.ClienteDaScegliere) {
		scriviLog("parse: vendita non riconosciuta")
		avvisoVisibile("Vendita non riconosciuta",
			"Non ho letto il totale. Apri Winfarm sulla vendita e riprova.")
		return
	}
	// In Winfarm spesso non c'e' un cliente selezionato: importo e prodotti ci
	// sono lo stesso, quindi non si perde la vendita. Si apre la scheda
	// compilata e il cliente lo sceglie la farmacia (con il suo indirizzo).
	if letto.ClienteDaScegliere && testo(letto.Campi, "cliente") == "" {
		scriviLog("vendita: nessun cliente in Winfarm, apro la scheda con importo e prodotti")
		apriModulo("", letto.Campi, letto.ProdottiTesto)
		notifica("Scegli il cliente",
			"Vendita letta: importo e prodotti sono già nella scheda.", false)
		return
	}
	cliente := testo(letto.Campi, "cliente")
	riferimento := ""
	if letto.Intestazione != nil {
		riferimento = testo(letto.Intestazione, "riferimento")
	}
	scriviLog("vendita riconosciuta: %s rif=%s", cliente, riferimento)
	statoConsegna, risposta := creaConsegna(letto.Campi, riferimento)
	switch statoConsegna {
	case 200:
		scriviLog("consegna creata per %s", cliente)
		notifica("Consegna creata", cliente+" · apri PharmaTrack per pagamento e indirizzo", false)
	case 409:
		avvisoVisibile("Già importata", "Questa vendita è già una consegna in PharmaTrack.")
	case 401:
		avvisoVisibile("Chiave revocata",
			"Questo PC non è più collegato. Scarica di nuovo il programma da Integrazioni.")
	case 402:
		avvisoVisibile("Piano Professional scaduto", "Le integrazioni sono chiuse: riattiva il piano per usarle.")
	case 422:
		scriviLog("consegna: cliente da inserire")
		apriModulo(cliente, letto.Campi, letto.ProdottiTesto)
		avvisoVisibile("Serve l'indirizzo", "Ho aperto il modulo: scegli il cliente o aggiungilo con l'indirizzo.")
	default:
		dettaglio := testo(risposta, "detail")
		scriviLog("consegna: stato %d %s", statoConsegna, dettaglio)
		avvisoVisibile("Consegna non creata", fmt.Sprintf("%s (%d)", dettaglio, statoConsegna))
	}
}

func apriModulo(cliente string, campi map[string]interface{}, prodotti string) {
	url := strings.TrimRight(configurazione.BaseURL, "/") + "/quick?customer_name=" + urlEscape(cliente)
	if importo := testo(campi, "importo"); importo != "" {
		url += "&amount=" + urlEscape(strings.ReplaceAll(importo, ",", "."))
	}
	if cf := testo(campi, "codice_fiscale"); cf != "" {
		url += "&fiscal_code=" + urlEscape(cf)
	}
	if prodotti != "" {
		url += "&prodotti=" + urlEscape(prodotti)
	}
	apriUrl(url)
}

func urlEscape(valore string) string {
	sostituzioni := strings.NewReplacer(" ", "%20", "&", "%26", "#", "%23", "?", "%3F", "+", "%2B", "'", "%27", "%", "%25")
	return sostituzioni.Replace(valore)
}

// --- aggiornamenti ---

func controllaAggiornamento(manuale bool) {
	aggiorna, err := battito()
	if err != nil {
		scriviLog("battito fallito: %v", err)
		if manuale {
			notifica("PharmaTrack non risponde", "Controlla la connessione e riprova.", true)
		}
		return
	}
	if !aggiorna {
		if manuale {
			notifica("Già aggiornato", fmt.Sprintf("Versione %d, l'ultima disponibile.", versione), false)
		}
		return
	}
	eseguibile, err := os.Executable()
	if err != nil {
		return
	}
	nuovo := percorsoNuovo()
	scriviLog("aggiornamento: scarico in %s", nuovo)
	if err := scaricaEseguibile(nuovo); err != nil {
		scriviLog("aggiornamento fallito: %v", err)
		notifica("Aggiornamento non riuscito", "Riprovo al prossimo avvio.", true)
		return
	}
	avviaSostituzione(eseguibile, nuovo)
}

// avviaSostituzione lascia un piccolo script che, quando questo processo è
// uscito, mette il file nuovo al posto del vecchio e riapre il programma:
// Windows non lascia sovrascrivere un eseguibile in esecuzione.
func avviaSostituzione(vecchio, nuovo string) {
	cartella := filepath.Dir(vecchio)
	script := filepath.Join(cartella, "aggiorna-consegna-veloce.cmd")
	contenuto := "@echo off\r\n" +
		"timeout /t 3 /nobreak >nul\r\n" +
		":attendi\r\n" +
		"del \"" + vecchio + ".vecchio\" >nul 2>&1\r\n" +
		"move \"" + vecchio + "\" \"" + vecchio + ".vecchio\" >nul 2>&1\r\n" +
		"if exist \"" + vecchio + "\" (timeout /t 2 /nobreak >nul & goto attendi)\r\n" +
		"move \"" + nuovo + "\" \"" + vecchio + "\" >nul 2>&1\r\n" +
		"start \"\" \"" + vecchio + "\"\r\n" +
		"del \"%~f0\"\r\n"
	if err := os.WriteFile(script, []byte(contenuto), 0o700); err != nil {
		scriviLog("aggiornamento: script non scritto: %v", err)
		return
	}
	eseguiNascosto("cmd.exe", "/C \""+script+"\"")
	notifica("Aggiornamento in corso", "Il programma si riapre tra pochi secondi.", false)
	time.Sleep(1200 * time.Millisecond)
	os.Exit(0)
}

// --- finestra e ciclo dei messaggi ---

func finestraMessaggi(hwnd, messaggio, wparam, lparam uintptr) uintptr {
	switch messaggio {
	case wmHotKey:
		go prendiVendita()
		return 0
	case uintptr(messaggioTray):
		switch uint32(lparam) & 0xffff {
		case wmLButtonUp, wmLButtonDbl:
			go prendiVendita()
		case wmRButtonUp:
			mostraMenu()
		}
		return 0
	case wmCommand:
		eseguiComando(wparam & 0xffff)
		return 0
	case wmDestroy:
		procPostQuitMessage.Call(0)
		return 0
	}
	esito, _, _ := procDefWindowProc.Call(hwnd, messaggio, wparam, lparam)
	return esito
}

func mappaAvvio(attivo bool) string {
	if attivo {
		return "Il programma parte da solo all'accensione del PC."
	}
	return "Il programma non parte più da solo: avvialo dal collegamento."
}

func cambiaTasto() {
	if !registrato {
		tastoScelto = 0
	}
	nuovo := combinazioni[(tastoScelto+1)%len(combinazioni)]
	procUnregisterHotKey.Call(finestra, 1)
	registrato = false
	if registraTasto(nuovo) {
		tastoScelto = (tastoScelto + 1) % len(combinazioni)
		configurazione.Tasto = tastoCorrente
		_ = salvaConfigurazione(configurazione)
		notifica("Tasto cambiato", "Da adesso: "+tastoCorrente, false)
		return
	}
	notifica("Tasto non disponibile", "Quel tasto è già usato da un altro programma: ne provo un altro.", true)
}

func creaFinestra() bool {
	istanza, _, _ := procGetModuleHandle.Call(0)
	classe := "PharmaTrackConsegnaVeloce"
	var wc wndClassEx
	wc.CbSize = uint32(unsafe.Sizeof(wc))
	wc.LpfnWndProc = procWndProc
	wc.HInstance = istanza
	wc.LpszClassName = puntatoreUtf16(classe)
	if esito, _, _ := procRegisterClassEx.Call(uintptr(unsafe.Pointer(&wc))); esito == 0 {
		scriviLog("RegisterClassEx fallita")
		return false
	}
	// Finestra normale ma mai mostrata (stile 0, nessun WS_VISIBLE).
	// Prima era una finestra "message only": il menu si apriva ma
	// SetForegroundWindow su di lei non ha effetto, quindi TrackPopupMenu
	// chiudeva la tendina senza mandare il comando scelto.
	finestra, _, _ = procCreateWindowEx.Call(0,
		uintptr(unsafe.Pointer(wc.LpszClassName)), 0, 0, 0, 0, 0, 0,
		0, 0, istanza, 0)
	if finestra == 0 {
		scriviLog("CreateWindowEx fallita")
		return false
	}
	return true
}

func istanzaSingola() bool {
	maniglia, _, _ := procCreateMutex.Call(0, 0, uintptr(unsafe.Pointer(puntatoreUtf16("PharmaTrackConsegnaVeloce"))))
	if maniglia == 0 {
		return true
	}
	ultimo, _, _ := kernel32.NewProc("GetLastError").Call()
	if ultimo == errorAlreadyExists {
		mostraMessaggio("Consegna veloce", "Il programma è già in esecuzione: cerca la croce verde vicino all'orologio.")
		return false
	}
	return true
}

func cicloMessaggi() {
	var messaggio msgStruct
	for {
		esito, _, _ := procGetMessage.Call(uintptr(unsafe.Pointer(&messaggio)), 0, 0, 0)
		if esito == 0 || esito == ^uintptr(0) {
			return
		}
		procTranslateMessage.Call(uintptr(unsafe.Pointer(&messaggio)))
		procDispatchMessage.Call(uintptr(unsafe.Pointer(&messaggio)))
	}
}

func iconaSuDisco() string {
	dati, err := risorsaIcona.ReadFile("assets/icona.ico")
	if err != nil {
		scriviLog("icona mancante: %v", err)
		return ""
	}
	percorso := percorsoIcona()
	if err := os.WriteFile(percorso, dati, 0o600); err != nil {
		return ""
	}
	return percorso
}

func avviaBattito() {
	go func() {
		time.Sleep(8 * time.Second)
		for {
			controllaAggiornamento(false)
			// Il lettore dello schermo vive sul server: si riscarica da solo,
			// cosi' una correzione al riconoscimento arriva senza reinstallare.
			_ = assicuraLettore()
			time.Sleep(intervalloBattito)
		}
	}()
}

func selfTest() int {
	problemi := []string{}
	modificatori, tasto, ok := leggiCombinazione("Ctrl+Shift+C")
	if !ok || modificatori != 6 || tasto != vkC {
		problemi = append(problemi, "combinazione Ctrl+Shift+C non letta")
	}
	if _, _, ok := leggiCombinazione("F9"); ok {
		problemi = append(problemi, "F9 da solo non deve essere accettato")
	}
	if _, _, ok := leggiCombinazione("Ctrl+Shift+X+p"); ok {
		problemi = append(problemi, "combinazione inventata accettata")
	}
	if dati, err := risorsaIcona.ReadFile("assets/icona.ico"); err != nil || len(dati) < 100 {
		problemi = append(problemi, "icona non incorporata")
	}
	// L'icona vicino all'orologio e' il modo in cui il programma esiste: se
	// l'API che la aggiunge non si trova, la versione precedente moriva in
	// silenzio al primo doppio clic. Qui si controlla che si risolva davvero.
	if apiIconaOrologio() == nil {
		problemi = append(problemi, "Shell_NotifyIconW non risolta (icona impossibile)")
	}
	for _, controllo := range []struct {
		nome string
		proc *syscall.LazyProc
	}{
		{"RegisterHotKey", procRegisterHotKey},
		{"SendInput", procSendInput},
		{"OpenClipboard", procOpenClipboard},
		{"CreatePopupMenu", procCreatePopupMenu},
		{"TrackPopupMenu", procTrackPopupMenu},
	} {
		if errore := controllo.proc.Find(); errore != nil {
			problemi = append(problemi, controllo.nome+" non trovata")
		}
	}
	if !creaFinestra() {
		problemi = append(problemi, "finestra di messaggi non creata")
	} else {
		// Una finestra "message only" non puo' passare in primo piano, e senza
		// primo piano TrackPopupMenu chiude il menu senza mandare il comando:
		// il pulsante smetteva di rispondere. Deve essere una finestra normale.
		if padre, _, _ := procGetParent.Call(finestra); padre != 0 {
			problemi = append(problemi, "finestra agganciata a HWND_MESSAGE: il menu non risponderebbe")
		}
		procDestroyWindow.Call(finestra)
	}
	esito := "ok"
	if len(problemi) > 0 {
		esito = "problemi: " + strings.Join(problemi, "; ")
	}
	rapporto := fmt.Sprintf("consegna-veloce versione %d\n%s\n", versione, esito)
	_ = os.WriteFile(filepath.Join(os.TempDir(), "consegna-veloce-selftest.txt"), []byte(rapporto), 0o600)
	if len(problemi) > 0 {
		return 1
	}
	return 0
}

func main() {
	prova := flag.Bool("self-test", false, "verifica che l'eseguibile funzioni e termina")
	mostraVersione := flag.Bool("version", false, "stampa la versione")
	flag.Parse()
	if *mostraVersione {
		fmt.Printf("consegna-veloce %d\n", versione)
		return
	}
	if *prova {
		os.Exit(selfTest())
	}
	apriLog()
	scriviLog("avvio versione %d (%s)", versione, percorsoPerLog())
	// Se qualcosa va storto qui dentro, il programma non deve sparire in
	// silenzio: l'errore finisce nel registro e in una finestra.
	defer func() {
		if guasto := recover(); guasto != nil {
			scriviLog("errore grave: %v", guasto)
			mostraMessaggio("Consegna veloce",
				fmt.Sprintf("Il programma si e' fermato all'avvio.\n\nDettaglio: %v\n\nIl registro completo e' in:\n%s", guasto, percorsoLog()))
		}
	}()
	if !istanzaSingola() {
		return
	}
	caricata, err := caricaConfigurazione()
	if err != nil {
		mostraMessaggio("Consegna veloce",
			"Manca la configurazione.\n\nScarica di nuovo il programma da PharmaTrack → Integrazioni: il file arriva già collegato alla tua farmacia.")
		return
	}
	configurazione = caricata
	cfg = caricata
	statoAvvio = avvioAutomaticoAttivo()
	scriviLog("farmacia %s su %s", configurazione.Farmacia, configurazione.BaseURL)
	// L'indirizzo delle chiamate va scritto: quando il 3/12 l'eseguibile ha
	// risposto "battito 405" per mezz'ora, il registro non diceva a quale
	// indirizzo stesse parlando.
	scriviLog("server: %s", configurazione.API())
	if configurazione.APIURL == "" {
		scriviLog("attenzione: configurazione senza api_url, uso l'indirizzo del sito (puo' rispondere 405)")
	}
	if percorso, erroreExec := os.Executable(); erroreExec == nil {
		scriviLog("eseguibile: %s", percorso)
	}
	if !creaFinestra() {
		mostraMessaggio("Consegna veloce", "Non sono riuscito ad aprire la finestra di Windows. Vedi il registro nel menu dell'icona.")
		return
	}
	icona = caricaIcona(iconaSuDisco())
	if !aggiungiIcona(finestra, icona, "Consegna veloce — "+primoNome()) {
		mostraMessaggio("Consegna veloce",
			"Non sono riuscito a mettere l'icona vicino all'orologio, quindi il programma non puo' restare attivo.\n\nProva a chiudere e riaprire il programma. Se succede ancora, manda a PharmaTrack il file:\n"+percorsoLog())
		return
	}
	tasto := configurazione.Tasto
	if tasto == "" {
		tasto = combinazioni[0]
	}
	registraTasto(tasto)
	notifica("Consegna veloce attiva",
		"Premi "+tastoCorrente+" in Winfarm con la vendita selezionata.", false)
	avviaBattito()
	cicloMessaggi()
}

func primoNome() string {
	if configurazione != nil && configurazione.Farmacia != "" {
		return configurazione.Farmacia
	}
	return "Winfarm"
}
