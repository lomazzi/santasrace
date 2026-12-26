/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * SuonoBlitzenMX.js v1.0 - voce della Blitzen MX con Web Audio (contesto condiviso con SuonoCatsExpress)
 * monocilindrico quattro tempi con cambiate simulate, aspirazione, sferragliare del cingolo, neve sollevata
 */

class SuonoBlitzenMX {

    static async prepara(contestoEsistente) {
        // stesso contesto e limitatore delle altre vetture
        return SuonoCatsExpress.prepara(contestoEsistente);
    }

    static sblocca() { return SuonoCatsExpress.sblocca(); }

    static volumeGenerale(v) { SuonoCatsExpress.volumeGenerale(v); }

    static async collega(slitta, opzioni = {}) {
        // crea il suono della moto e lo sincronizza a ogni frame
        await SuonoBlitzenMX.prepara(opzioni.contesto);
        return new SuonoBlitzenMX(slitta, opzioni);
    }

    constructor(slitta, opzioni) {
        // grafo: scoppi (dente di sega + quadra) -> saturazione -> passa basso; rumori filtrati; somma -> aria -> panner
        this.slitta = slitta;
        this.scena = slitta.scena;
        this.opzioni = Object.assign({
            volume: 1.0, spaziale: true, hrtf: false, distanzaRiferimento: 4, distanzaMassima: 240,
            attenuazione: 1.1, distanzaSilenzio: 160, effettoDoppler: 1.0, marce: [0, 0.16, 0.32, 0.5, 0.7, 0.9]
        }, opzioni);
        const ctx = SuonoCatsExpress._contesto;
        this.ctx = ctx;
        this.uscita = ctx.createGain();
        this.uscita.gain.value = this.opzioni.volume;
        if (this.opzioni.spaziale) {
            this.panner = new PannerNode(ctx, {
                panningModel: this.opzioni.hrtf ? 'HRTF' : 'equalpower', distanceModel: 'inverse',
                refDistance: this.opzioni.distanzaRiferimento, maxDistance: this.opzioni.distanzaMassima,
                rolloffFactor: this.opzioni.attenuazione
            });
            this.uscita.connect(this.panner);
            this.panner.connect(SuonoCatsExpress._generale);
        } else this.uscita.connect(SuonoCatsExpress._generale);
        const g = v => { const n = ctx.createGain(); n.gain.value = v; return n; };
        const filtro = (tipo, f, q) => { const n = ctx.createBiquadFilter(); n.type = tipo; n.frequency.value = f; n.Q.value = q; return n; };
        const sorgente = buffer => { const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.start(0, Math.random()); return s; };
        this.aria = filtro('lowpass', 18000, 0.5);
        this.somma = g(1);
        this.somma.connect(this.aria);
        this.aria.connect(this.uscita);

        this.scoppio = ctx.createOscillator(); this.scoppio.type = 'sawtooth';
        this.scoppio2 = ctx.createOscillator(); this.scoppio2.type = 'square';
        this.armonica = ctx.createOscillator(); this.armonica.type = 'sawtooth';
        this.saturazione = ctx.createWaveShaper();
        const curva = new Float32Array(1024);
        for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curva[i] = Math.tanh(x * 3.2); }
        this.saturazione.curve = curva;
        this.filtroMotore = filtro('lowpass', 600, 3);
        this.volScoppio2 = g(0.6); this.volArmonica = g(0.25);
        this.volMotore = g(0);
        this.scoppio.connect(this.saturazione);
        this.scoppio2.connect(this.volScoppio2); this.volScoppio2.connect(this.saturazione);
        this.armonica.connect(this.volArmonica); this.volArmonica.connect(this.saturazione);
        this.saturazione.connect(this.filtroMotore); this.filtroMotore.connect(this.volMotore); this.volMotore.connect(this.somma);

        this.aspira = sorgente(SuonoCatsExpress._bianco);
        this.filtroAspira = filtro('bandpass', 700, 1.6);
        this.volAspira = g(0);
        this.aspira.connect(this.filtroAspira); this.filtroAspira.connect(this.volAspira); this.volAspira.connect(this.somma);

        this.cingolo = sorgente(SuonoCatsExpress._marrone);
        this.filtroCingolo = filtro('bandpass', 220, 2.2);
        this.volCingolo = g(0);
        this.cingolo.connect(this.filtroCingolo); this.filtroCingolo.connect(this.volCingolo); this.volCingolo.connect(this.somma);

        this.neve = sorgente(SuonoCatsExpress._bianco);
        this.filtroNeve = filtro('bandpass', 1100, 0.6);
        this.volNeve = g(0);
        this.neve.connect(this.filtroNeve); this.filtroNeve.connect(this.volNeve); this.volNeve.connect(this.somma);

        [this.scoppio, this.scoppio2, this.armonica].forEach(o => o.start());
        this._posPrima = null;
        this._velSorgente = BABYLON.Vector3.Zero();
        this._doppler = 1;
        this._giriMotore = 0.15;
        this._marcia = 1;
        this._taglio = 0;
        this._osservatore = this.scena.onAfterRenderObservable.add(() => this.aggiorna(this.scena.getEngine().getDeltaTime() / 1000));
    }

    impostaVolume(v) {
        // volume di questa vettura
        this.uscita.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
    }

    _giri(dt) {
        // regime simulato: marce in base alla velocita', fuorigiri in impennata o a vuoto, scalata con taglio d'accensione
        const s = this.slitta, o = this.opzioni;
        const vmax = s.opzioni.velocitaMassima || 44;
        const fr = Math.min(1, Math.abs(s.velocita) / vmax);
        let marcia = 1;
        while (marcia < o.marce.length - 1 && fr > o.marce[marcia]) marcia++;
        if (marcia > this._marcia) this._taglio = 0.09;
        this._marcia = marcia;
        const a = o.marce[marcia - 1], b = o.marce[marcia];
        const nella = Math.max(0, Math.min(1, (fr - a) / Math.max(0.01, b - a)));
        const gas = s.acceleratore || 0;
        let obiettivo = 0.28 + 0.68 * nella;
        if (s.impennata > 0.15 || s.inAria) obiettivo = Math.max(obiettivo, 0.6 + 0.35 * gas);
        obiettivo = gas > 0.05 ? obiettivo : Math.min(obiettivo, 0.2 + 0.5 * nella);
        if (s.fase === 'spento') obiettivo = 0;
        else if (s.fase === 'avviamento') obiettivo = 0.1;
        this._taglio = Math.max(0, this._taglio - dt);
        if (this._taglio > 0) obiettivo *= 0.72;
        const tau = obiettivo > this._giriMotore ? 0.08 : 0.16;
        this._giriMotore += (obiettivo - this._giriMotore) * (1 - Math.exp(-dt / tau));
        return this._giriMotore;
    }

    aggiorna(dt) {
        // traduce lo stato della moto in frequenze e volumi
        dt = Math.min(Math.max(dt, 0), 0.1);
        const s = this.slitta, t = this.ctx.currentTime, o = this.opzioni;
        if (this.ctx.state !== 'running') return;
        SuonoCatsExpress.prototype._ascoltatore.call(this, dt);
        let distanza = 0;
        if (this.panner) {
            const pos = s.radice.getAbsolutePosition().add(new BABYLON.Vector3(0, 0.7, 0));
            if (this._posPrima && dt > 0) {
                const v = pos.subtract(this._posPrima).scale(1 / dt);
                if (v.length() < 200) this._velSorgente = BABYLON.Vector3.Lerp(this._velSorgente, v, 0.25);
            }
            this._posPrima = pos.clone();
            const P = this.panner;
            P.positionX.setTargetAtTime(pos.x, t, 0.02); P.positionY.setTargetAtTime(pos.y, t, 0.02); P.positionZ.setTargetAtTime(-pos.z, t, 0.02);
            const orecchio = SuonoCatsExpress._posAscoltatorePrima || pos;
            const verso = pos.subtract(orecchio);
            distanza = verso.length();
            if (distanza > 0.01) {
                verso.scaleInPlace(1 / distanza);
                const vAsc = SuonoCatsExpress._velAscoltatore || BABYLON.Vector3.Zero();
                const vr = BABYLON.Vector3.Dot(this._velSorgente.subtract(vAsc), verso);
                const obiettivo = Math.min(1.6, Math.max(0.6, 343 / (343 + vr * o.effettoDoppler)));
                this._doppler += (obiettivo - this._doppler) * (1 - Math.exp(-dt / 0.08));
            }
            this.aria.frequency.setTargetAtTime(Math.max(900, 18000 / (1 + distanza / 22)), t, 0.05);
        }
        const attivo = distanza < o.distanzaSilenzio ? 1 : 0;
        const dop = this._doppler;
        const acceso = s.fase !== 'spento' ? 1 : 0;
        const avvio = s.fase === 'avviamento' ? 1 : 0;
        const giri = this._giri(dt);
        const gas = s.acceleratore || 0, vel = Math.abs(s.velocita);
        const rpm = 1600 + giri * 9900;
        const f = (rpm / 120) * dop * (1 + 0.04 * avvio * Math.sin(t * 25));
        this.scoppio.frequency.setTargetAtTime(f, t, 0.02);
        this.scoppio2.frequency.setTargetAtTime(f * 0.5, t, 0.02);
        this.armonica.frequency.setTargetAtTime(f * 2.01, t, 0.02);
        this.filtroMotore.frequency.setTargetAtTime((380 + 2600 * giri * (0.45 + 0.55 * gas)) * dop, t, 0.03);
        this.volMotore.gain.setTargetAtTime(attivo * (acceso * (0.07 + 0.16 * giri * (0.5 + 0.5 * gas)) + avvio * 0.06) * (this._taglio > 0 ? 0.5 : 1), t, 0.03);
        this.filtroAspira.frequency.setTargetAtTime((500 + 1800 * giri) * dop, t, 0.04);
        this.volAspira.gain.setTargetAtTime(attivo * acceso * gas * (0.02 + 0.07 * giri), t, 0.04);
        this.filtroCingolo.frequency.setTargetAtTime(140 + vel * 9, t, 0.06);
        this.cingolo.playbackRate.setTargetAtTime(0.7 + Math.min(1.4, vel / 30), t, 0.08);
        this.volCingolo.gain.setTargetAtTime(attivo * Math.min(0.16, vel * 0.006) * (s.inAria ? 0.35 : 1), t, 0.06);
        this.filtroNeve.frequency.setTargetAtTime(600 + vel * 34, t, 0.08);
        this.volNeve.gain.setTargetAtTime(attivo * Math.min(0.12, vel * 0.004) * (s.inAria ? 0.1 : 1), t, 0.08);
    }

    distruggi() {
        // scollega tutto
        this.scena.onAfterRenderObservable.remove(this._osservatore);
        [this.scoppio, this.scoppio2, this.armonica, this.aspira, this.cingolo, this.neve].forEach(n => { try { n.stop(); } catch (e) { } });
        this.uscita.disconnect();
        if (this.panner) this.panner.disconnect();
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = SuonoBlitzenMX;
if (typeof window !== 'undefined') window.SuonoBlitzenMX = SuonoBlitzenMX;
