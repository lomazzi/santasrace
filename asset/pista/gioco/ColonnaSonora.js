/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * ColonnaSonora.js v1.2 - brano di sottofondo a ciclo continuo: volume pieno a gioco fermo, abbassato durante la corsa
 */

class ColonnaSonora {

    static get PREDEFINITI() {
        // volumi su scala 0..1 del volume massimo del dispositivo
        return { attiva: true, volumeMassimo: 0.5, volumeGara: 0.1 };
    }

    constructor(opzioni = {}) {
        // il contesto audio nasce solo al primo gesto dell'utente (sblocca)
        this.o = Object.assign({ url: 'christmas01.mp3', dissolvenza: 1.4 }, ColonnaSonora.PREDEFINITI, opzioni);
        this._modo = 'massimo';
        this.stato = 'in attesa';
        this.errore = null;
        this.diretta = false;
        this._volumeDiretto = 0;
        this._visibilita = () => {
            if (!this.audio) return;
            if (document.hidden) this.audio.pause();
            else if (this.o.attiva && this.stato !== 'errore') this._suona();
        };
        this._riprova = () => {
            // un tocco o un tasto qualsiasi sblocca un avvio rifiutato dal browser
            if (this.audio && this.o.attiva && this.audio.paused && this.stato !== 'errore') this._suona();
            if (this._ctx && this._ctx.state !== 'running') this._ctx.resume();
        };
    }

    sblocca() {
        // da chiamare dentro un clic o un tocco: crea il contesto e avvia il brano
        if (this.audio) { this._riprova(); return; }
        try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { }
        const a = new Audio();
        a.crossOrigin = 'anonymous';
        a.loop = true; a.preload = 'auto'; a.setAttribute('playsinline', ''); a.src = this.o.url;
        a.addEventListener('error', () => {
            if (this.audio === a && !this.diretta) { this._passaADiretta(); return; }
            this._segnalaErrore(a);
        });
        a.addEventListener('playing', () => { this.stato = 'in riproduzione'; this.errore = null; });
        this.audio = a;
        const Contesto = window.AudioContext || window.webkitAudioContext;
        try {
            if (!Contesto) throw new Error('Web Audio assente');
            this._ctx = new Contesto();
            this._fonte = this._ctx.createMediaElementSource(a);
            this._guadagno = this._ctx.createGain();
            this._guadagno.gain.value = 0;
            this._fonte.connect(this._guadagno).connect(this._ctx.destination);
            if (this._ctx.state !== 'running') this._ctx.resume();
        } catch (e) {
            this._ctx = null; this._guadagno = null;
            this.diretta = true;
        }
        document.addEventListener('visibilitychange', this._visibilita);
        ['pointerdown', 'keydown', 'touchend'].forEach(ev => addEventListener(ev, this._riprova, { passive: true }));
        if (this.o.attiva) this._suona();
        setTimeout(() => this._controllaContesto(), 1500);
    }

    _segnalaErrore(a) {
        // messaggio leggibile dal codice d'errore del browser
        const codici = { 1: 'caricamento interrotto', 2: 'errore di rete', 3: 'file non decodificabile', 4: 'file non trovato, non accessibile o formato non supportato' };
        this.stato = 'errore';
        this.errore = (codici[a.error && a.error.code] || 'errore') + ': ' + this.o.url;
    }

    _passaADiretta() {
        // riproduzione senza Web Audio: serve quando il server non permette l'accesso al flusso (redirezioni, intestazioni CORS)
        const vecchio = this.audio, t = vecchio ? vecchio.currentTime || 0 : 0;
        if (vecchio) { vecchio.pause(); vecchio.removeAttribute('src'); vecchio.load(); }
        const a = new Audio();
        a.loop = true; a.preload = 'auto'; a.setAttribute('playsinline', ''); a.src = this.o.url;
        a.volume = 0;
        a.addEventListener('playing', () => { this.stato = 'in riproduzione'; this.errore = null; });
        a.addEventListener('error', () => this._segnalaErrore(a));
        try { if (t) a.currentTime = t; } catch (e) { }
        this.audio = a; this.diretta = true; this._guadagno = null;
        if (this.stato !== 'errore') this.stato = 'in caricamento';
        if (this.o.attiva) this._suona();
    }

    _controllaContesto() {
        // contesto rimasto sospeso con il brano partito: si passa al volume dell'elemento audio
        if (!this._ctx || this.diretta || !this.audio || this.audio.paused) return;
        if (this._ctx.state === 'running') return;
        this._passaADiretta();
    }

    _suona() {
        // avvio con dissolvenza in entrata
        if (!this.audio || this.stato === 'errore') return;
        if (this._ctx && this._ctx.state !== 'running') this._ctx.resume();
        const p = this.audio.play();
        if (p && p.catch) p.catch(e => {
            if (this.stato === 'errore') return;
            this.stato = 'bloccato';
            this.errore = e && e.name === 'NotAllowedError' ? 'avvio bloccato dal browser: tocca lo schermo' : (e && e.message) || 'avvio non riuscito';
        });
        this._applica();
    }

    modo(nome) {
        // 'massimo' (gioco fermo, presentazione, replay) oppure 'gara'
        if (nome === this._modo) return;
        this._modo = nome;
        this._applica();
    }

    imposta(valori) {
        // attiva, volumeMassimo, volumeGara (anche parziali)
        const prima = this.o.attiva;
        Object.assign(this.o, valori || {});
        this.o.volumeMassimo = Math.max(0, Math.min(1, +this.o.volumeMassimo));
        this.o.volumeGara = Math.max(0, Math.min(1, +this.o.volumeGara));
        if (this.o.attiva && !prima) this._suona();
        this._applica();
        return this.impostazioni();
    }

    impostazioni() {
        // valori correnti da salvare
        return { attiva: this.o.attiva, volumeMassimo: this.o.volumeMassimo, volumeGara: this.o.volumeGara };
    }

    volumeObiettivo() {
        // volume verso cui sta andando il brano
        if (!this.o.attiva) return 0;
        return this._modo === 'gara' ? this.o.volumeGara : this.o.volumeMassimo;
    }

    descrizione() {
        // stato leggibile per il pannello
        if (!this.o.attiva) return 'Colonna sonora spenta.';
        if (this.errore) return 'Colonna sonora: ' + this.errore;
        if (this.stato === 'in riproduzione') {
            const v = Math.round(this.volumeObiettivo() * 10);
            return `In riproduzione: ${this.o.url.split('/').pop()} (volume ${v}/10${this.diretta ? ', riproduzione semplice' : ''}). Se non senti nulla controlla il volume del dispositivo e, su iPhone, l'interruttore del silenzioso.`;
        }
        return this.audio ? 'Colonna sonora in caricamento…' : 'La colonna sonora parte con "Inizia la corsa".';
    }

    _applica() {
        // dissolvenza verso il volume del modo corrente; spento = pausa a fine dissolvenza
        const obiettivo = this.volumeObiettivo();
        clearTimeout(this._pausaRitardata);
        if (this._guadagno) {
            const g = this._guadagno.gain, t = this._ctx.currentTime;
            g.cancelScheduledValues(t);
            g.setValueAtTime(g.value, t);
            g.setTargetAtTime(obiettivo, t, this.o.dissolvenza / 3);
        } else if (this.audio) {
            this._dissolviDiretto(obiettivo);
        }
        if (!this.o.attiva) this._pausaRitardata = setTimeout(() => { if (!this.o.attiva && this.audio) this.audio.pause(); }, this.o.dissolvenza * 1500);
    }

    _dissolviDiretto(obiettivo) {
        // dissolvenza sul volume dell'elemento audio (dove il browser lo permette)
        cancelAnimationFrame(this._cicloDiretto);
        const inizio = performance.now(), da = this.audio.volume;
        const passo = () => {
            const k = Math.min(1, (performance.now() - inizio) / (this.o.dissolvenza * 1000));
            try { this.audio.volume = da + (obiettivo - da) * k; } catch (e) { }
            if (k < 1) this._cicloDiretto = requestAnimationFrame(passo);
        };
        passo();
    }

    distruggi() {
        // rilascio
        document.removeEventListener('visibilitychange', this._visibilita);
        ['pointerdown', 'keydown', 'touchend'].forEach(ev => removeEventListener(ev, this._riprova));
        if (this.audio) { this.audio.pause(); this.audio.src = ''; }
        if (this._ctx) this._ctx.close();
    }
}

if (typeof window !== 'undefined') window.ColonnaSonora = ColonnaSonora;
