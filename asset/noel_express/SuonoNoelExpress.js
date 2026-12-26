/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * SuonoNoelExpress.js v1.0 - sintesi procedurale del suono della Noel Express
 * motore radiale a 5 cilindri, elica bipala, pattini sulla neve, motorino di avviamento
 */

const CODICE_PROCESSORE_NOEL = `
class ProcessoreNoel extends AudioWorkletProcessor {

    static get parameterDescriptors() {
        return [
            { name: 'giri', defaultValue: 0, minValue: 0, maxValue: 1.3, automationRate: 'k-rate' },
            { name: 'carico', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
            { name: 'velocita', defaultValue: 0, minValue: 0, maxValue: 80, automationRate: 'k-rate' },
            { name: 'motorino', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
            { name: 'scoppi', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
            { name: 'mancate', defaultValue: 0.01, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
            { name: 'doppler', defaultValue: 1, minValue: 0.3, maxValue: 3, automationRate: 'k-rate' },
            { name: 'attivo', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' }
        ];
    }

    constructor(opzioni) {
        // stato del generatore: fasi, filtri, linea di ritardo dello scarico
        super();
        const o = (opzioni && opzioni.processorOptions) || {};
        this.fc = sampleRate;
        this.cilindri = o.cilindri || 5;
        this.giriMax = o.giriMax || 2400;
        this.pale = o.pale || 2;
        this.denti = o.denti || 22;
        this.seme = (o.seme || ((Math.random() * 4294967295) >>> 0)) >>> 0 || 1;
        this.squilibrio = [];
        for (let i = 0; i < this.cilindri; i++) this.squilibrio.push(0.9 + 0.2 * this.caso());
        this.faseCiclo = 0;
        this.prossimo = 0;
        this.impulsoT = 1e9; this.impulsoDurata = 1; this.impulsoAmp = 0;
        this.scoppioT = 1e9; this.scoppioAmp = 0;
        this.tictacT = 1e9; this.tictacAmp = 0;
        this.r1 = this.passaBanda(95, 1.6);
        this.r2 = this.passaBanda(320, 3.5);
        this.r3 = this.passaBanda(1150, 2.5);
        this.lpDiretto = this.passaBasso(700, 0.7);
        this.hpTictac = this.passaAlto(3200, 0.7);
        const lunghezza = o.tuboMetri || 0.85;
        this.ritardo = Math.max(8, Math.round(2 * lunghezza / 343 * this.fc));
        this.linea = new Float32Array(4096);
        this.scrivi = 0;
        this.smorzaTubo = 0;
        this.faseMotorino = 0;
        this.bpMotorino = this.passaBanda(780, 1.4);
        this.hpMotorino = this.passaAlto(2500, 0.7);
        this.faseElica = 0;
        this.oscillazione = 0;
        this.fasiArmoniche = [0, 0.7, 1.9, 2.3, 4.1, 5.0];
        this.bpSoffio = this.passaBanda(600, 0.8);
        this.bpFruscio = this.passaBanda(2600, 0.7);
        this.lpRombo = this.passaBasso(140, 0.7);
        this.lpGrano = this.passaBasso(1900, 0.7);
        this.granoT = 1e9; this.granoDurata = 1; this.granoAmp = 0;
        this.faseIngranaggi = 0;
    }

    caso() {
        // xorshift32: rumore veloce e riproducibile
        let x = this.seme;
        x ^= x << 13; x >>>= 0;
        x ^= x >>> 17;
        x ^= x << 5; x >>>= 0;
        this.seme = x;
        return x / 4294967296;
    }

    rumore() {
        // rumore bianco centrato
        return this.caso() * 2 - 1;
    }

    biquad(b0, b1, b2, a0, a1, a2) {
        // filtro biquadratico normalizzato con stato
        return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
    }

    passaBanda(f, q) {
        // passa banda RBJ a guadagno di picco unitario
        const w = 2 * Math.PI * f / this.fc, al = Math.sin(w) / (2 * q);
        return this.biquad(al, 0, -al, 1 + al, -2 * Math.cos(w), 1 - al);
    }

    passaBasso(f, q) {
        // passa basso RBJ
        const w = 2 * Math.PI * f / this.fc, al = Math.sin(w) / (2 * q), c = Math.cos(w);
        return this.biquad((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al);
    }

    passaAlto(f, q) {
        // passa alto RBJ
        const w = 2 * Math.PI * f / this.fc, al = Math.sin(w) / (2 * q), c = Math.cos(w);
        return this.biquad((1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al);
    }

    ritara(filtro, f, q) {
        // nuova frequenza centrale mantenendo lo stato
        const n = this.passaBanda(f, q);
        filtro.b0 = n.b0; filtro.b1 = n.b1; filtro.b2 = n.b2; filtro.a1 = n.a1; filtro.a2 = n.a2;
    }

    filtra(f, x) {
        // un campione attraverso il biquad
        const y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
        f.x2 = f.x1; f.x1 = x; f.y2 = f.y1; f.y1 = y;
        return y;
    }

    scoppio(giriHz, carico, mancate, scoppi) {
        // accensione di un cilindro: impulso di pressione allo scarico
        const c = this.prossimo;
        this.prossimo = (this.prossimo + 1) % this.cilindri;
        const gauss = (this.caso() + this.caso() + this.caso() - 1.5) * 0.8;
        let amp = this.squilibrio[c] * (1 + 0.16 * gauss) * (0.5 + 0.5 * carico);
        if (this.caso() < mancate) amp *= 0.14;
        this.impulsoAmp = amp;
        this.impulsoT = 0;
        const durata = (60 / 360) / Math.max(giriHz, 0.5);
        this.impulsoDurata = Math.max(0.0016, Math.min(0.012, durata)) * this.fc;
        this.tictacT = 0;
        this.tictacAmp = 0.5 + 0.5 * this.caso();
        if (carico < 0.3 && scoppi > 0 && this.caso() < scoppi * 0.32) {
            this.scoppioT = -Math.floor(this.caso() * 0.004 * this.fc);
            this.scoppioAmp = 1.6 + 1.4 * this.caso();
        }
    }

    process(ingressi, uscite, parametri) {
        // tre canali: 0 motore, 1 elica, 2 pattini
        const uscita = uscite[0];
        const m = uscita[0], e = uscita[1], p = uscita[2];
        const n = m.length;
        if (parametri.attivo[0] < 0.5) {
            m.fill(0); if (e) e.fill(0); if (p) p.fill(0);
            return true;
        }
        const dop = parametri.doppler[0];
        const giri = parametri.giri[0];
        const carico = parametri.carico[0];
        const vel = parametri.velocita[0];
        const motorino = parametri.motorino[0];
        const scoppi = parametri.scoppi[0];
        const mancate = parametri.mancate[0];
        const giriHz = giri * this.giriMax / 60;
        const giriPercepiti = giriHz * dop;
        const passoCiclo = giriPercepiti / (2 * this.fc);
        const passoElica = giriPercepiti / this.fc;
        const ampSoffio = 0.28 * Math.pow(giri, 2.2);
        const ampRonzio = 0.2 * Math.pow(giri, 1.8);
        const nv = Math.min(1, vel / 25);
        const ampFruscio = 0.09 * Math.pow(nv, 1.2);
        const ampRombo = 0.4 * nv;
        const tassoGrani = (vel > 0.3 ? 6 + vel * 10 : 0) / this.fc;
        const ampIngranaggi = 0.010 * Math.pow(giri, 1.5);
        this.ritara(this.bpSoffio, (420 + 1700 * giri) * dop, 0.8);
        const ritardo = Math.max(8, Math.round(this.ritardo / dop));
        const sogliaScoppio = 1 / this.cilindri;
        this.oscillazione += (this.rumore() * 0.08 - this.oscillazione * 0.02);
        for (let i = 0; i < n; i++) {
            const precedente = this.faseCiclo;
            this.faseCiclo += passoCiclo;
            if (this.faseCiclo >= 1) this.faseCiclo -= 1;
            const settore = Math.floor(this.faseCiclo / sogliaScoppio);
            const settorePrima = Math.floor(precedente / sogliaScoppio);
            if (settore !== settorePrima && giriHz > 0.2) this.scoppio(giriPercepiti, carico, mancate, scoppi);

            let ecc = 0;
            if (this.impulsoT < this.impulsoDurata) {
                const k = this.impulsoT / this.impulsoDurata;
                const fin = Math.sin(Math.PI * k);
                ecc = this.impulsoAmp * fin * (0.55 + 0.45 * this.rumore());
                this.impulsoT++;
            }
            if (this.scoppioT < 0) {
                this.scoppioT++;
            } else if (this.scoppioT < 0.03 * this.fc) {
                const dec = Math.exp(-this.scoppioT / (0.0045 * this.fc));
                ecc += this.scoppioAmp * dec * (this.scoppioT < 24 ? 1.6 : this.rumore());
                this.scoppioT++;
            }
            const ritorno = this.linea[(this.scrivi - ritardo + 4096) & 4095];
            this.smorzaTubo += 0.35 * (ritorno - this.smorzaTubo);
            const tubo = ecc + this.smorzaTubo * 0.55;
            this.linea[this.scrivi] = tubo;
            this.scrivi = (this.scrivi + 1) & 4095;
            let motore = 0.9 * this.filtra(this.r1, tubo) + 1.45 * this.filtra(this.r2, tubo)
                + 0.55 * this.filtra(this.r3, tubo) + 0.35 * this.filtra(this.lpDiretto, tubo);
            if (this.tictacT < 0.0012 * this.fc) {
                motore += this.filtra(this.hpTictac, this.rumore()) * 0.05 * this.tictacAmp * (0.4 + giri);
                this.tictacT++;
            } else {
                this.filtra(this.hpTictac, 0);
            }
            this.faseIngranaggi += giriPercepiti * this.denti / this.fc;
            if (this.faseIngranaggi > 1) this.faseIngranaggi -= 1;
            motore += Math.sin(2 * Math.PI * this.faseIngranaggi) * ampIngranaggi;
            if (motorino > 0.001) {
                const carichiCompressione = 1 - 0.18 * Math.max(0, Math.sin(2 * Math.PI * this.faseCiclo * this.cilindri));
                this.faseMotorino += (52 * carichiCompressione * dop) / this.fc;
                if (this.faseMotorino > 1) this.faseMotorino -= 1;
                const dente = (this.faseMotorino * 2 - 1);
                const ronzioElettrico = this.filtra(this.bpMotorino, dente + 0.25 * this.rumore());
                const stridio = this.filtra(this.hpMotorino, this.rumore()) * 0.25;
                motore += motorino * (ronzioElettrico * 0.6 + stridio * 0.15) * carichiCompressione;
            }
            m[i] = motore;

            if (e) {
                this.faseElica += passoElica;
                if (this.faseElica > 1e6) this.faseElica -= 1e6;
                const fasePale = this.faseElica * this.pale;
                const fp = fasePale - Math.floor(fasePale);
                const inv = 0.5 + 0.5 * Math.cos(2 * Math.PI * fp);
                const env = inv * inv * inv * inv;
                const soffio = this.filtra(this.bpSoffio, this.rumore()) * (0.22 + 0.78 * env) * ampSoffio;
                let ronzio = 0;
                for (let k = 1; k <= 6; k++) {
                    ronzio += Math.sin(2 * Math.PI * k * fp + this.fasiArmoniche[k - 1]) / Math.pow(k, 1.15);
                }
                e[i] = soffio + ronzio * ampRonzio * (1 + this.oscillazione);
            }

            if (p) {
                let pat = this.filtra(this.bpFruscio, this.rumore()) * ampFruscio
                    + this.filtra(this.lpRombo, this.rumore()) * ampRombo;
                if (this.granoT >= this.granoDurata && this.caso() < tassoGrani) {
                    this.granoT = 0;
                    this.granoDurata = (0.004 + 0.01 * this.caso()) * this.fc;
                    this.granoAmp = (0.12 + 0.3 * this.caso()) * Math.pow(nv, 0.8);
                }
                let grano = 0;
                if (this.granoT < this.granoDurata) {
                    grano = this.rumore() * this.granoAmp * Math.exp(-4 * this.granoT / this.granoDurata);
                    this.granoT++;
                }
                pat += this.filtra(this.lpGrano, grano) * 1.6;
                p[i] = pat;
            }
        }
        return true;
    }
}
registerProcessor('processore-noel', ProcessoreNoel);
`;

class SuonoNoelExpress {

    static codiceProcessore() {
        // sorgente del worklet, usato anche per il rendering offline
        return CODICE_PROCESSORE_NOEL;
    }

    static async registra(contesto) {
        // carica il worklet una sola volta per contesto
        if (!SuonoNoelExpress._registrati) SuonoNoelExpress._registrati = new WeakSet();
        if (SuonoNoelExpress._registrati.has(contesto)) return;
        const url = URL.createObjectURL(new Blob([CODICE_PROCESSORE_NOEL], { type: 'application/javascript' }));
        await contesto.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        SuonoNoelExpress._registrati.add(contesto);
    }

    static catena(contesto, destinazione, seme) {
        // generatore + equalizzazione dei tre canali, verso la destinazione indicata
        const nodo = new AudioWorkletNode(contesto, 'processore-noel', {
            numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [3],
            processorOptions: { seme: seme || 0, cilindri: 5, giriMax: 2400, pale: 2, denti: 22, tuboMetri: 0.85 }
        });
        const divisore = contesto.createChannelSplitter(3);
        nodo.connect(divisore);
        const saturazione = contesto.createWaveShaper();
        const curva = new Float32Array(1024);
        for (let i = 0; i < 1024; i++) {
            const x = i / 511.5 - 1;
            curva[i] = Math.tanh(1.8 * x) / Math.tanh(1.8);
        }
        saturazione.curve = curva;
        saturazione.oversample = '2x';
        const tonoMotore = contesto.createBiquadFilter();
        tonoMotore.type = 'lowpass'; tonoMotore.frequency.value = 2400; tonoMotore.Q.value = 0.6;
        const corpoMotore = contesto.createBiquadFilter();
        corpoMotore.type = 'lowshelf'; corpoMotore.frequency.value = 160; corpoMotore.gain.value = 1;
        const volMotore = contesto.createGain(); volMotore.gain.value = 0.8;
        const tonoElica = contesto.createBiquadFilter();
        tonoElica.type = 'highshelf'; tonoElica.frequency.value = 3000; tonoElica.gain.value = -6;
        const volElica = contesto.createGain(); volElica.gain.value = 0.5;
        const volPattini = contesto.createGain(); volPattini.gain.value = 0.45;
        const somma = contesto.createGain(); somma.gain.value = 1;
        divisore.connect(saturazione, 0); saturazione.connect(corpoMotore); corpoMotore.connect(tonoMotore);
        tonoMotore.connect(volMotore); volMotore.connect(somma);
        divisore.connect(tonoElica, 1); tonoElica.connect(volElica); volElica.connect(somma);
        divisore.connect(volPattini, 2); volPattini.connect(somma);
        const aria = contesto.createBiquadFilter();
        aria.type = 'lowpass'; aria.frequency.value = 18000; aria.Q.value = 0.5;
        somma.connect(aria);
        aria.connect(destinazione);
        return { nodo, saturazione, tonoMotore, volMotore, volElica, volPattini, somma, aria,
                 p: n => nodo.parameters.get(n) };
    }

    static async prepara(contestoEsistente) {
        // contesto audio condiviso tra tutte le slitte con limitatore finale
        if (SuonoNoelExpress._contesto) return SuonoNoelExpress._contesto;
        const ctx = contestoEsistente || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
        const limitatore = ctx.createDynamicsCompressor();
        limitatore.threshold.value = -10; limitatore.knee.value = 6; limitatore.ratio.value = 8;
        limitatore.attack.value = 0.003; limitatore.release.value = 0.15;
        const generale = ctx.createGain(); generale.gain.value = 0.9;
        generale.connect(limitatore); limitatore.connect(ctx.destination);
        await SuonoNoelExpress.registra(ctx);
        SuonoNoelExpress._contesto = ctx;
        SuonoNoelExpress._generale = generale;
        SuonoNoelExpress._agganciaSblocco();
        return ctx;
    }

    static _agganciaSblocco() {
        // i browser avviano l'audio solo dopo un gesto dell'utente
        const sblocca = () => SuonoNoelExpress.sblocca();
        ['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, sblocca, { once: true, capture: true }));
    }

    static sblocca() {
        // da chiamare in un gestore di click o tasto
        const ctx = SuonoNoelExpress._contesto;
        if (ctx && ctx.state !== 'running') return ctx.resume();
        return Promise.resolve();
    }

    static volumeGenerale(v) {
        // volume complessivo di tutte le slitte
        if (SuonoNoelExpress._generale) SuonoNoelExpress._generale.gain.setTargetAtTime(v, SuonoNoelExpress._contesto.currentTime, 0.05);
    }

    static async collega(slitta, opzioni = {}) {
        // crea il suono di una slitta e lo sincronizza a ogni frame
        await SuonoNoelExpress.prepara(opzioni.contesto);
        return new SuonoNoelExpress(slitta, opzioni);
    }

    constructor(slitta, opzioni) {
        // catena, panner 3D e osservatore di frame
        this.slitta = slitta;
        this.scena = slitta.scena;
        this.opzioni = Object.assign({
            volume: 1.0, spaziale: true, hrtf: false, distanzaRiferimento: 4, distanzaMassima: 220,
            attenuazione: 1.1, distanzaSilenzio: 140, effettoDoppler: 1.0
        }, opzioni);
        const ctx = SuonoNoelExpress._contesto;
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
            this.panner.connect(SuonoNoelExpress._generale);
        } else {
            this.uscita.connect(SuonoNoelExpress._generale);
        }
        this.c = SuonoNoelExpress.catena(ctx, this.uscita, (Math.random() * 1e9) >>> 0);
        this._acceleratorePrima = 0;
        this._caduta = 0;
        this._scoppiTimer = 0;
        this._faseAudio = slitta.fase;
        this._tempoAcceso = 99;
        this._motorino = 0;
        this._posPrima = null;
        this._velSorgente = BABYLON.Vector3.Zero();
        this._doppler = 1;
        this._carico = 0;
        this._osservatore = this.scena.onAfterRenderObservable.add(() => {
            this.aggiorna(this.scena.getEngine().getDeltaTime() / 1000);
        });
    }

    impostaVolume(v) {
        // volume di questa slitta
        this.uscita.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
    }

    _ascoltatore(dt) {
        // la camera attiva fa da orecchio, una volta per frame per tutta la scena
        const id = this.scena.getFrameId();
        if (SuonoNoelExpress._frameAscoltatore === id) return;
        SuonoNoelExpress._frameAscoltatore = id;
        const cam = this.scena.activeCamera;
        if (!cam) return;
        const pos = cam.globalPosition;
        const avanti = cam.getDirection(BABYLON.Axis.Z);
        const alto = cam.getDirection(BABYLON.Axis.Y);
        const L = this.ctx.listener, t = this.ctx.currentTime;
        if (SuonoNoelExpress._posAscoltatorePrima && dt > 0) {
            SuonoNoelExpress._velAscoltatore = pos.subtract(SuonoNoelExpress._posAscoltatorePrima).scale(1 / dt);
        }
        SuonoNoelExpress._posAscoltatorePrima = pos.clone();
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
        // traduce lo stato della slitta in parametri del generatore
        dt = Math.min(Math.max(dt, 0), 0.1);
        const s = this.slitta, c = this.c, t = this.ctx.currentTime, o = this.opzioni;
        if (this.ctx.state !== 'running') return;
        this._ascoltatore(dt);

        if (s.fase !== this._faseAudio) {
            if (s.fase === 'acceso' && this._faseAudio === 'avviamento') this._tempoAcceso = 0;
            this._faseAudio = s.fase;
        }
        this._tempoAcceso += dt;
        const motorinoObiettivo = s.fase === 'avviamento' ? 1 : 0;
        this._motorino += (motorinoObiettivo - this._motorino) * (1 - Math.exp(-dt / (motorinoObiettivo ? 0.05 : 0.12)));

        let mancate;
        if (s.fase === 'spento') mancate = 1;
        else if (s.fase === 'avviamento') mancate = s.tempoFase > s.opzioni.durataAvviamento * 0.75 ? 0.45 : 0.93;
        else mancate = 0.006 + 0.09 * Math.exp(-this._tempoAcceso / 1.6) + (s.giri < 0.16 ? 0.012 : 0);

        const caricoObiettivo = s.fase === 'acceso' ? Math.max(0.1, s.acceleratore) : (s.fase === 'avviamento' ? 0.6 : 0);
        this._carico += (caricoObiettivo - this._carico) * (1 - Math.exp(-dt / 0.06));

        const caduta = this._acceleratorePrima - s.acceleratore;
        this._acceleratorePrima = s.acceleratore;
        this._caduta = Math.max(0, this._caduta * Math.exp(-dt / 0.25) + caduta);
        if (this._caduta > 0.35 && s.giri > 0.5) { this._scoppiTimer = 1.8; this._caduta = 0; }
        this._scoppiTimer = Math.max(0, this._scoppiTimer - dt);
        const scoppi = s.fase === 'acceso'
            ? Math.max(this._scoppiTimer / 1.8 * 0.9, (s.acceleratore < 0.08 && s.giri > 0.45) ? 0.06 : 0) : 0;

        let distanza = 0;
        if (this.panner) {
            const pos = s.radice.getAbsolutePosition().add(new BABYLON.Vector3(0, 0.9, 0));
            if (this._posPrima && dt > 0) {
                const v = pos.subtract(this._posPrima).scale(1 / dt);
                this._velSorgente = BABYLON.Vector3.Lerp(this._velSorgente, v, 0.25);
            }
            this._posPrima = pos.clone();
            const P = this.panner;
            P.positionX.setTargetAtTime(pos.x, t, 0.02); P.positionY.setTargetAtTime(pos.y, t, 0.02); P.positionZ.setTargetAtTime(-pos.z, t, 0.02);
            const orecchio = SuonoNoelExpress._posAscoltatorePrima || pos;
            const verso = pos.subtract(orecchio);
            distanza = verso.length();
            if (distanza > 0.01) {
                verso.scaleInPlace(1 / distanza);
                const vAsc = SuonoNoelExpress._velAscoltatore || BABYLON.Vector3.Zero();
                const vr = BABYLON.Vector3.Dot(this._velSorgente.subtract(vAsc), verso);
                const obiettivo = Math.min(1.6, Math.max(0.6, 343 / (343 + vr * o.effettoDoppler)));
                this._doppler += (obiettivo - this._doppler) * (1 - Math.exp(-dt / 0.08));
            }
            c.aria.frequency.setTargetAtTime(Math.max(900, 18000 / (1 + distanza / 22)), t, 0.05);
        }
        const attivo = distanza < o.distanzaSilenzio ? 1 : 0;

        const g = s.giri;
        c.p('giri').setValueAtTime(g, t);
        c.p('carico').setValueAtTime(this._carico, t);
        c.p('velocita').setValueAtTime(Math.abs(s.velocita), t);
        c.p('motorino').setValueAtTime(this._motorino, t);
        c.p('scoppi').setValueAtTime(scoppi, t);
        c.p('mancate').setValueAtTime(mancate, t);
        c.p('doppler').setValueAtTime(this._doppler, t);
        c.p('attivo').setValueAtTime(attivo, t);
        c.tonoMotore.frequency.setTargetAtTime(1500 + 5200 * g * (0.4 + 0.6 * this._carico), t, 0.04);
        c.volMotore.gain.setTargetAtTime(0.75 + 0.3 * this._carico, t, 0.04);
    }

    distruggi() {
        // scollega tutto e libera il generatore
        this.scena.onAfterRenderObservable.remove(this._osservatore);
        this.c.p('attivo').setValueAtTime(0, this.ctx.currentTime);
        this.c.nodo.disconnect();
        this.uscita.disconnect();
        if (this.panner) this.panner.disconnect();
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = SuonoNoelExpress;
if (typeof window !== 'undefined') window.SuonoNoelExpress = SuonoNoelExpress;
