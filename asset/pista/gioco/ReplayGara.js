/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * ReplayGara.js v1.3 - registrazione continua e riproduzione con moviola della slitta del giocatore e delle vetture avversarie
 */

class ReplayGara {

    static get CAMPI() {
        // t, posizione(3), rotazione(4), giri, gas, sterzo, velocita, stop, fase, sospensione y, beccheggio, giro, tempo giro, stato proprio della vettura(2)
        return 20;
    }

    constructor(scena, guida, slitta, opzioni = {}) {
        // buffer circolare a frequenza fissa
        this.scena = scena;
        this.guida = guida;
        this.slitta = slitta;
        this.o = Object.assign({ frequenza: 30, durataMassima: 300, concorrente: null, particelle: [], ciclico: false, altri: [] }, opzioni);
        this.capacita = Math.ceil(this.o.frequenza * this.o.durataMassima);
        this.dati = new Float32Array(this.capacita * ReplayGara.CAMPI);
        this.impostaAltri(this.o.altri);
        this.scritti = 0;
        this.testa = 0;
        this.orologio = 0;
        this._accumulo = 0;
        this.registrando = false;
        this.inRiproduzione = false;
        this.velocita = 1;
        this.inPausa = false;
        this.tGioco = 0;
        this._fasi = ['spento', 'avviamento', 'acceso'];
        this._osservatore = scena.onBeforeRenderObservable.add(() => {
            const dt = Math.min(0.1, scena.getEngine().getDeltaTime() / 1000);
            if (this.inRiproduzione) this._riproduci(dt);
            else if (this.registrando) this._registra(dt);
        });
    }

    impostaAltri(altri) {
        // vetture avversarie registrate insieme al giocatore: [{ guida, slitta, concorrente }]; la registrazione riparte da zero
        this.altri = (altri || []).filter(a => a && a.guida && a.slitta).map(a => Object.assign({}, a, { dati: new Float32Array(this.capacita * ReplayGara.CAMPI) }));
        this.azzera();
    }

    _tracce() {
        // giocatore per primo, poi gli avversari
        // la traccia del giocatore resta lo stesso oggetto: conserva lo stato di ritorno salvato all'ingresso
        if (!this._giocatore) this._giocatore = { guida: this.guida, slitta: this.slitta, concorrente: this.o.concorrente, dati: this.dati };
        return [this._giocatore, ...this.altri];
    }

    avviaRegistrazione() {
        // da chiamare al via
        this.registrando = true;
    }

    azzera() {
        // svuota la registrazione (nuova gara)
        this.scritti = 0; this.testa = 0; this.orologio = 0; this._accumulo = 0;
    }

    _registra(dt) {
        // campione dello stato corrente a frequenza fissa
        this.orologio += dt;
        this._accumulo += dt;
        const passo = 1 / this.o.frequenza;
        if (this._accumulo < passo) return;
        this._accumulo = Math.min(this._accumulo - passo, passo);
        const b = this.testa * ReplayGara.CAMPI;
        for (const tr of this._tracce()) {
            const s = tr.slitta, c = tr.guida.corpo, q = c.rotationQuaternion, conc = tr.concorrente, d = tr.dati;
            d[b] = this.orologio;
            d[b + 1] = c.position.x; d[b + 2] = c.position.y; d[b + 3] = c.position.z;
            d[b + 4] = q.x; d[b + 5] = q.y; d[b + 6] = q.z; d[b + 7] = q.w;
            d[b + 8] = s.giri; d[b + 9] = s.acceleratore; d[b + 10] = s.sterzo; d[b + 11] = s.velocita;
            d[b + 12] = s.statoStop ? 1 : 0; d[b + 13] = Math.max(0, this._fasi.indexOf(s.fase));
            d[b + 14] = s.radice.position.y; d[b + 15] = s.radice.rotation.x;
            d[b + 16] = conc ? conc.giro : 0; d[b + 17] = conc ? conc.tempoGiro : 0;
            const proprio = s.valoriReplay ? s.valoriReplay() : null;
            d[b + 18] = proprio ? proprio[0] : 0; d[b + 19] = proprio ? proprio[1] : 0;
        }
        this.testa = (this.testa + 1) % this.capacita;
        this.scritti = Math.min(this.scritti + 1, this.capacita);
    }

    _base(i) {
        // offset nel buffer dell'i-esimo campione dal piu' vecchio
        return ((this.testa - this.scritti + i + this.capacita) % this.capacita) * ReplayGara.CAMPI;
    }

    _t(i) {
        // istante del campione i
        return this.dati[this._base(i)];
    }

    durata() {
        // secondi registrati
        return this.scritti > 1 ? this._t(this.scritti - 1) - this._t(0) : 0;
    }

    avvia(ultimiSecondi) {
        // entra in riproduzione: sospende la fisica della slitta e salva lo stato per il ritorno in gara
        if (this.scritti < 2 || this.inRiproduzione) return false;
        for (const tr of this._tracce()) {
            const s = tr.slitta;
            tr.ritorno = { giri: s.giri, fase: s.fase, acceleratore: s.acceleratore, sterzo: s.sterzo, velocita: s.velocita, stop: s.statoStop,
                           y: s.radice.position.y, rx: s.radice.rotation.x, eraInPausa: tr.guida.inPausa, proprio: s.valoriReplay ? s.valoriReplay() : null };
            tr.guida.sospendi();
        }
        this.inRiproduzione = true;
        this.inPausa = false;
        const t0 = this._t(0), t1 = this._t(this.scritti - 1);
        this.tGioco = ultimiSecondi ? Math.max(t0, t1 - ultimiSecondi) : t0;
        this._indice = 0;
        this._scalaTempo();
        return true;
    }

    esci() {
        // ritorno alla gara esattamente dove era stata lasciata
        if (!this.inRiproduzione) return;
        this.inRiproduzione = false;
        for (const tr of this._tracce()) {
            const s = tr.slitta, r = tr.ritorno;
            if (!r) continue;
            if (!r.eraInPausa) tr.guida.riprendi();
            s.giri = r.giri; s.fase = r.fase; s.acceleratore = r.acceleratore;
            s.impostaSterzo(r.sterzo); s.impostaVelocita(r.velocita); s.impostaStop(r.stop);
            s.radice.position.y = r.y; s.radice.rotation.x = r.rx;
            if (r.proprio && s.applicaReplay) s.applicaReplay(r.proprio[0], r.proprio[1]);
        }
        this.velocita = 1; this.inPausa = false;
        this._scalaTempo();
    }

    impostaVelocita(v) {
        // moviola: 0.25, 0.5, 1, 2
        this.velocita = v;
        this._scalaTempo();
    }

    pausa(attiva) {
        // fermo immagine
        this.inPausa = attiva === undefined ? !this.inPausa : !!attiva;
        if (!this.inPausa && this.tGioco >= this._t(this.scritti - 1) - 1e-3) this.tGioco = this._t(0);
        this._scalaTempo();
        return this.inPausa;
    }

    cerca(frazione) {
        // salto a una posizione della registrazione (0..1)
        if (this.scritti < 2) return;
        const t0 = this._t(0), t1 = this._t(this.scritti - 1);
        this.tGioco = t0 + Math.max(0, Math.min(1, frazione)) * (t1 - t0);
        this._indice = 0;
    }

    salta(secondi) {
        // avanti o indietro di qualche secondo
        if (this.scritti < 2) return;
        this.tGioco = Math.max(this._t(0), Math.min(this._t(this.scritti - 1), this.tGioco + secondi));
        this._indice = 0;
    }

    _scalaTempo() {
        // animazioni di slitta e pilota e particelle seguono la moviola
        const scala = this.inRiproduzione ? (this.inPausa ? 0 : this.velocita) : 1;
        this.scena.scalaTempo = scala;
        this.o.particelle.forEach(ps => {
            if (!ps) return;
            if (ps._velocitaBase === undefined) ps._velocitaBase = ps.updateSpeed;
            ps.updateSpeed = ps._velocitaBase * scala;
        });
    }

    _cercaCampione(t) {
        // indice del campione che precede t (ricerca binaria)
        let a = 0, b = this.scritti - 1;
        while (b - a > 1) {
            const m = (a + b) >> 1;
            if (this._t(m) <= t) a = m; else b = m;
        }
        return a;
    }

    _riproduci(dt) {
        // avanzamento e applicazione dello stato interpolato
        const t0 = this._t(0), t1 = this._t(this.scritti - 1);
        if (!this.inPausa) {
            this.tGioco += dt * this.velocita;
            if (this.tGioco >= t1) {
                if (this.o.ciclico) this.tGioco = t0;
                else { this.tGioco = t1; this.inPausa = true; this._scalaTempo(); }
            }
        }
        const i = this._cercaCampione(this.tGioco);
        const j = Math.min(i + 1, this.scritti - 1);
        const A = this._base(i), B = this._base(j);
        const ta = this.dati[A], tb = this.dati[B];
        const k = tb > ta ? Math.max(0, Math.min(1, (this.tGioco - ta) / (tb - ta))) : 0;
        for (const tr of this._tracce()) {
            const d = tr.dati;
            const mix = n => d[A + n] + (d[B + n] - d[A + n]) * k;
            const c = tr.guida.corpo, s = tr.slitta;
            c.position.set(mix(1), mix(2), mix(3));
            BABYLON.Quaternion.SlerpToRef(new BABYLON.Quaternion(d[A + 4], d[A + 5], d[A + 6], d[A + 7]),
                new BABYLON.Quaternion(d[B + 4], d[B + 5], d[B + 6], d[B + 7]), k, c.rotationQuaternion);
            s.giri = mix(8);
            s.acceleratore = mix(9);
            s.impostaSterzo(mix(10));
            s.impostaVelocita(mix(11));
            s.impostaStop(d[(k < 0.5 ? A : B) + 12] > 0.5);
            s.fase = this._fasi[d[(k < 0.5 ? A : B) + 13] | 0];
            s.radice.position.y = mix(14);
            s.radice.rotation.x = mix(15);
            if (s.applicaReplay) s.applicaReplay(mix(18), mix(19));
        }
        const d = this.dati;
        this.giro = d[A + 16];
        this.tempoGiro = d[A + 17] + (d[B + 17] - d[A + 17]) * k;
    }

    stato() {
        // valori per la barra di regia
        const t0 = this.scritti ? this._t(0) : 0;
        const durata = this.durata();
        return { tempo: this.tGioco - t0, durata, frazione: durata ? (this.tGioco - t0) / durata : 0,
                 velocita: this.velocita, inPausa: this.inPausa, giro: this.giro, tempoGiro: this.tempoGiro };
    }

    distruggi() {
        // rimozione
        if (this.inRiproduzione) this.esci();
        this.scena.onBeforeRenderObservable.remove(this._osservatore);
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = ReplayGara;
if (typeof window !== 'undefined') window.ReplayGara = ReplayGara;
