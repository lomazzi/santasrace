/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * SuonoCatsExpress.js v1.0 - voce della Cat's Express con Web Audio
 * trazione elettromeccanica, sibilo della turbina, rombo della combustione, fiammata all'innesto, neve sotto gli sci
 */

class SuonoCatsExpress {

    static _rumore(ctx, secondi, tipo) {
        // buffer di rumore bianco o marrone in loop
        const n = Math.floor(ctx.sampleRate * secondi);
        const b = ctx.createBuffer(1, n, ctx.sampleRate);
        const d = b.getChannelData(0);
        let ultimo = 0;
        for (let i = 0; i < n; i++) {
            const bianco = Math.random() * 2 - 1;
            if (tipo === 'marrone') { ultimo = (ultimo + 0.02 * bianco) / 1.02; d[i] = ultimo * 3.5; }
            else d[i] = bianco;
        }
        return b;
    }

    static async prepara(contestoEsistente) {
        // contesto audio condiviso tra le vetture con limitatore finale
        if (SuonoCatsExpress._contesto) return SuonoCatsExpress._contesto;
        const ctx = contestoEsistente || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
        const limitatore = ctx.createDynamicsCompressor();
        limitatore.threshold.value = -10; limitatore.knee.value = 6; limitatore.ratio.value = 8;
        limitatore.attack.value = 0.003; limitatore.release.value = 0.15;
        const generale = ctx.createGain(); generale.gain.value = 0.9;
        generale.connect(limitatore); limitatore.connect(ctx.destination);
        SuonoCatsExpress._contesto = ctx;
        SuonoCatsExpress._generale = generale;
        SuonoCatsExpress._bianco = SuonoCatsExpress._rumore(ctx, 2, 'bianco');
        SuonoCatsExpress._marrone = SuonoCatsExpress._rumore(ctx, 3, 'marrone');
        const sblocca = () => SuonoCatsExpress.sblocca();
        ['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, sblocca, { once: true, capture: true }));
        return ctx;
    }

    static sblocca() {
        // da chiamare in un gestore di click o tasto
        const ctx = SuonoCatsExpress._contesto;
        if (ctx && ctx.state !== 'running') return ctx.resume();
        return Promise.resolve();
    }

    static volumeGenerale(v) {
        // volume complessivo delle vetture
        if (SuonoCatsExpress._generale) SuonoCatsExpress._generale.gain.setTargetAtTime(v, SuonoCatsExpress._contesto.currentTime, 0.05);
    }

    static async collega(slitta, opzioni = {}) {
        // crea il suono di una vettura e lo sincronizza a ogni frame
        await SuonoCatsExpress.prepara(opzioni.contesto);
        return new SuonoCatsExpress(slitta, opzioni);
    }

    constructor(slitta, opzioni) {
        // grafo: sorgenti -> filtri -> guadagni -> somma -> aria -> panner -> generale
        this.slitta = slitta;
        this.scena = slitta.scena;
        this.opzioni = Object.assign({
            volume: 1.0, spaziale: true, hrtf: false, distanzaRiferimento: 4, distanzaMassima: 240,
            attenuazione: 1.1, distanzaSilenzio: 160, effettoDoppler: 1.0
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
        const sorgente = buffer => { const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.loopStart = Math.random(); s.start(0, Math.random()); return s; };
        this.aria = filtro('lowpass', 18000, 0.5);
        this.somma = g(1);
        this.somma.connect(this.aria);
        this.aria.connect(this.uscita);

        this.trazione = ctx.createOscillator(); this.trazione.type = 'sawtooth';
        this.trazione2 = ctx.createOscillator(); this.trazione2.type = 'square';
        this.filtroTrazione = filtro('lowpass', 500, 2);
        this.volTrazione = g(0);
        this.trazione.connect(this.filtroTrazione); this.trazione2.connect(this.filtroTrazione);
        this.filtroTrazione.connect(this.volTrazione); this.volTrazione.connect(this.somma);

        this.sibili = [1, 2.01, 3.03].map((k, i) => {
            const o = ctx.createOscillator(); o.type = i ? 'sine' : 'triangle';
            const v = g(0);
            o.connect(v); v.connect(this.somma); o.start();
            return { o, v, k, peso: [0.6, 0.32, 0.16][i] };
        });

        this.soffio = sorgente(SuonoCatsExpress._bianco);
        this.filtroSoffio = filtro('bandpass', 3000, 0.9);
        this.volSoffio = g(0);
        this.soffio.connect(this.filtroSoffio); this.filtroSoffio.connect(this.volSoffio); this.volSoffio.connect(this.somma);

        this.rombo = sorgente(SuonoCatsExpress._marrone);
        this.filtroRombo = filtro('lowpass', 300, 0.8);
        this.volRombo = g(0);
        this.rombo.connect(this.filtroRombo); this.filtroRombo.connect(this.volRombo); this.volRombo.connect(this.somma);

        this.neve = sorgente(SuonoCatsExpress._bianco);
        this.filtroNeve = filtro('bandpass', 900, 0.6);
        this.volNeve = g(0);
        this.neve.connect(this.filtroNeve); this.filtroNeve.connect(this.volNeve); this.volNeve.connect(this.somma);

        this.trazione.start(); this.trazione2.start();
        this._faseAudio = slitta.fase;
        this._posPrima = null;
        this._velSorgente = BABYLON.Vector3.Zero();
        this._doppler = 1;
        this._fiammata = 0;
        this._innestoPrima = !!slitta.turbinaInnestata;
        this._osservatore = this.scena.onAfterRenderObservable.add(() => this.aggiorna(this.scena.getEngine().getDeltaTime() / 1000));
    }

    impostaVolume(v) {
        // volume di questa vettura
        this.uscita.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
    }

    _ascoltatore(dt) {
        // la camera attiva fa da orecchio, una volta per frame
        const id = this.scena.getFrameId();
        if (SuonoCatsExpress._frameAscoltatore === id) return;
        SuonoCatsExpress._frameAscoltatore = id;
        const cam = this.scena.activeCamera;
        if (!cam) return;
        const pos = cam.globalPosition;
        const avanti = cam.getDirection(BABYLON.Axis.Z);
        const alto = cam.getDirection(BABYLON.Axis.Y);
        const L = this.ctx.listener, t = this.ctx.currentTime;
        if (SuonoCatsExpress._posAscoltatorePrima && dt > 0) {
            SuonoCatsExpress._velAscoltatore = pos.subtract(SuonoCatsExpress._posAscoltatorePrima).scale(1 / dt);
        }
        SuonoCatsExpress._posAscoltatorePrima = pos.clone();
        if (L.positionX) {
            L.positionX.setTargetAtTime(pos.x, t, 0.02); L.positionY.setTargetAtTime(pos.y, t, 0.02); L.positionZ.setTargetAtTime(-pos.z, t, 0.02);
            L.forwardX.setTargetAtTime(avanti.x, t, 0.02); L.forwardY.setTargetAtTime(avanti.y, t, 0.02); L.forwardZ.setTargetAtTime(-avanti.z, t, 0.02);
            L.upX.setTargetAtTime(alto.x, t, 0.02); L.upY.setTargetAtTime(alto.y, t, 0.02); L.upZ.setTargetAtTime(-alto.z, t, 0.02);
        } else {
            L.setPosition(pos.x, pos.y, -pos.z);
            L.setOrientation(avanti.x, avanti.y, -avanti.z, alto.x, alto.y, -alto.z);
        }
    }

    aggiorna(dt) {
        // traduce lo stato della vettura in frequenze e volumi
        dt = Math.min(Math.max(dt, 0), 0.1);
        const s = this.slitta, t = this.ctx.currentTime, o = this.opzioni;
        if (this.ctx.state !== 'running') return;
        this._ascoltatore(dt);

        let distanza = 0;
        if (this.panner) {
            const pos = s.radice.getAbsolutePosition().add(new BABYLON.Vector3(0, 0.8, 0));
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

        const innesto = !!s.turbinaInnestata;
        if (innesto && !this._innestoPrima) this._fiammata = 1;
        this._innestoPrima = innesto;
        this._fiammata = Math.max(0, this._fiammata - dt / 0.9);

        const acceso = s.fase !== 'spento' ? 1 : 0;
        const avvio = s.fase === 'avviamento' ? 1 : 0;
        const giri = s.giri, tur = s.turbina || 0, vel = Math.abs(s.velocita), gas = s.acceleratore;

        const fT = (38 + 150 * giri + 20 * avvio * Math.sin(t * 30)) * dop;
        this.trazione.frequency.setTargetAtTime(fT, t, 0.03);
        this.trazione2.frequency.setTargetAtTime(fT * 1.5, t, 0.03);
        this.filtroTrazione.frequency.setTargetAtTime(260 + 1300 * giri * (0.5 + 0.5 * gas), t, 0.04);
        this.volTrazione.gain.setTargetAtTime(attivo * (acceso * (0.05 + 0.13 * giri) + avvio * 0.08) * (1 - 0.55 * tur), t, 0.05);

        const minimoTurbina = acceso * (0.12 + 0.18 * giri);
        const rotore = Math.max(minimoTurbina, tur);
        const fS = (520 + 5200 * rotore + 600 * this._fiammata) * dop;
        this.sibili.forEach(x => {
            x.o.frequency.setTargetAtTime(Math.min(16000, fS * x.k), t, 0.05);
            x.v.gain.setTargetAtTime(attivo * x.peso * (0.012 * acceso + 0.10 * tur * (0.6 + 0.4 * gas)), t, 0.06);
        });
        this.filtroSoffio.frequency.setTargetAtTime((1800 + 5200 * tur) * dop, t, 0.05);
        this.volSoffio.gain.setTargetAtTime(attivo * (0.012 * acceso + 0.22 * tur * (0.5 + 0.5 * gas) + 0.35 * this._fiammata), t, 0.04);
        this.filtroRombo.frequency.setTargetAtTime((180 + 520 * tur + 900 * this._fiammata) * dop, t, 0.04);
        this.volRombo.gain.setTargetAtTime(attivo * (0.32 * tur * gas + 0.9 * this._fiammata), t, this._fiammata > 0.9 ? 0.01 : 0.05);
        this.rombo.playbackRate.setTargetAtTime(dop * (0.8 + 0.5 * tur), t, 0.05);

        this.filtroNeve.frequency.setTargetAtTime(500 + vel * 30, t, 0.08);
        this.volNeve.gain.setTargetAtTime(attivo * Math.min(0.12, vel * 0.004), t, 0.08);
    }

    distruggi() {
        // scollega tutto
        this.scena.onAfterRenderObservable.remove(this._osservatore);
        [this.trazione, this.trazione2, this.soffio, this.rombo, this.neve, ...this.sibili.map(x => x.o)].forEach(n => { try { n.stop(); } catch (e) { } });
        this.uscita.disconnect();
        if (this.panner) this.panner.disconnect();
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = SuonoCatsExpress;
if (typeof window !== 'undefined') window.SuonoCatsExpress = SuonoCatsExpress;
