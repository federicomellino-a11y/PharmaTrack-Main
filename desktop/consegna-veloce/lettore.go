//go:build windows

// Lettura della vendita dallo schermo.
//
// L'eseguibile non manda piu' Ctrl+C alla finestra di Winfarm: selezionare le
// righe non e' possibile in quel gestionale (3/12, Federico), quindi la vendita
// si legge come la legge lo script .ps1: accessibilita' di Windows per cliente,
// codice fiscale e totale, riconoscimento del testo di sistema per i prodotti.
//
// Quella logica non si riscrive in Go: sta in un solo posto sul server
// (backend/app/core/winfarm_lettore.py) e arriva qui come script PowerShell, che
// l'eseguibile scarica una volta e tiene in cache. Se il server la migliora,
// migliora su tutti i PC senza reinstallare niente.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

const nomeLettore = "lettore.ps1"

// candidatoFinestra e' una finestra di Winfarm trovata aperta: il lettore le
// elenca tutte e il programma le prova in ordine, perche' il 3/12 la prima
// scelta era una finestra da 78 controlli senza cliente ne' totale.
type candidatoFinestra struct {
	Titolo    string `json:"titolo"`
	Pid       int    `json:"pid"`
	Vendita   bool   `json:"vendita"`
	Controlli int    `json:"controlli"`
}

// letturaSchermo e' quello che il lettore scrive nel file di uscita.
type letturaSchermo struct {
	OK        bool                     `json:"ok"`
	Motivo    string                   `json:"motivo"`
	Controlli []string                 `json:"controlli"`
	Parole    []map[string]interface{} `json:"parole"`
	Candidati []candidatoFinestra      `json:"candidati"`
	Scelta    *candidatoFinestra       `json:"scelta"`
}

func percorsoLettore() string { return filepath.Join(cartellaDati(), nomeLettore) }
// Il file resta su disco dopo la lettura: se qualcosa non viene riconosciuto,
// e' quello che si manda all'assistenza per capire cosa ha visto il programma.
func percorsoLettura() string { return filepath.Join(cartellaDati(), "ultima-lettura.json") }

// scaricaLettore prende lo script di lettura dal server. Torna nil se e'
// arrivato; se non arriva, resta valido quello che c'e' gia' su disco.
func scaricaLettore() error {
	if cfg == nil {
		return fmt.Errorf("configurazione assente")
	}
	stato, dati, err := scaricaDaAPI("/api/integrations/winfarm/lettore")
	if err != nil {
		return err
	}
	if stato != 200 {
		return fmt.Errorf("lettore %d", stato)
	}
	if len(dati) < 500 {
		return fmt.Errorf("lettore troppo corto (%d byte)", len(dati))
	}
	if err := os.WriteFile(percorsoLettore(), dati, 0o600); err != nil {
		return err
	}
	scriviLog("lettore dello schermo aggiornato (%d byte)", len(dati))
	return nil
}

// assicuraLettore lo scarica se manca o se e' vecchio. Non blocca la lettura
// della vendita: se non c'e' rete e il file c'e' gia', si usa quello.
func assicuraLettore() bool {
	if _, err := os.Stat(percorsoLettore()); err != nil {
		if err := scaricaLettore(); err != nil {
			scriviLog("lettore non scaricato: %v", err)
		}
	} else if info, errore := os.Stat(percorsoLettore()); errore == nil {
		if time.Since(info.ModTime()) > 12*time.Hour {
			if err := scaricaLettore(); err != nil {
				scriviLog("lettore non aggiornato: %v", err)
			}
		}
	}
	_, err := os.Stat(percorsoLettore())
	return err == nil
}

// leggiSchermo fa girare il lettore e restituisce quello che ha visto.
// indice -1 = la finestra che il lettore ritiene migliore; soloControlli evita
// il riconoscimento del testo (lento) quando serve solo capire se i testi bastano.
func leggiSchermo(indice int, soloControlli bool) (*letturaSchermo, error) {
	if !assicuraLettore() {
		return nil, fmt.Errorf("lettore dello schermo non disponibile")
	}
	uscita := percorsoLettura()
	_ = os.Remove(uscita)
	contesto, annulla := context.WithTimeout(context.Background(), 30*time.Second)
	defer annulla()
	argomenti := []string{"-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
		"-File", percorsoLettore(), "-OutFile", uscita}
	if indice >= 0 {
		argomenti = append(argomenti, "-Indice", fmt.Sprintf("%d", indice))
	}
	if soloControlli {
		argomenti = append(argomenti, "-SoloControlli")
	}
	comando := exec.CommandContext(contesto, "powershell.exe", argomenti...)
	// -H windowsgui: senza questo flag si vedrebbe lampeggiare una finestra nera
	// a ogni pressione del tasto.
	comando.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if err := comando.Run(); err != nil {
		return nil, fmt.Errorf("lettore: %w", err)
	}
	dati, err := os.ReadFile(uscita)
	if err != nil {
		return nil, fmt.Errorf("lettura non scritta: %w", err)
	}
	var letto letturaSchermo
	if err := json.Unmarshal(dati, &letto); err != nil {
		return nil, fmt.Errorf("lettura non leggibile: %w", err)
	}
	return &letto, nil
}
