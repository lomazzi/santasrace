/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * BlitzenMX.js v1.0 - controller Babylon.js per blitzen_mx_v1.0.glb, moto da neve con sci e cingolo
 * spinta repentina, impennata tenuta col gas e chiusa col freno, piega in curva, derapata col gas, cingolo animato
 */

class BlitzenMX {

    static async carica(scena, cartella, file, opzioni = {}) {
        // import diretto del glb: un'istanza per chiamata
        const esito = await BABYLON.SceneLoader.ImportMeshAsync('', cartella, file, scena);
        esito.animationGroups.forEach(g => g.stop());
        return new BlitzenMX(scena, esito.meshes[0], opzioni);
    }

    constructor(scena, radiceGltf, opzioni = {}) {
        // nodi del modello, catena piega -> impennata, cingolo a istanze, luci e stato iniziale
        this.scena = scena;
        this.nome = 'Blitzen MX';
        this.assetto = 'moto';
        this.opzioni = Object.assign({
            autoAggiorna: true,
            bagliore: true,
            intensitaBagliore: 0.75,
            strato: null,
            luciReali: false,
            fumo: false,
            inerziaSalita: 0.18,
            inerziaDiscesa: 0.45,
            minimo: 0.12,
            angoloVolante: 0.5,
            angoloSterzo: 0.42,
            motoreAccesoAllAvvio: true,
            durataAvviamento: 0.9,
            luminositaLucine: 1.0,
            velocitaMassima: 160 / 3.6,
            spuntoBasso: 1150,
            piegaMassima: 0.62,
            impennata: {
                equilibrio: 1.10, limite: 1.30, gravita: 7.0, motore: 4.4, spunto: 6.5, velocitaSpunto: 22,
                freno: 15, smorzamento: 3.2, pilota: 16, comodo: 0.68, assistitoMassimo: 0.5
            },
            durataCaduta: 1.6
        }, opzioni);

        this.profiloGuida = {
            massa: 190,
            forzaMassima: 1300,
            resistenzaAria: 0.63,
            aderenzaLaterale: 7.0,
            derapataSopra: 45,
            sterzataMassima: 1.9,
            velocitaSterzoPieno: 6,
            prontezzaSterzo: 8,
            frenata: 8.5,
            spintaRetro: 220,
            sterzoInAria: 0.3,
            derapata: { soglia: 9, sterzoMinimo: 0.3, aderenza: 0.5, sovrasterzo: 1.3, controsterzo: 1.5, conserva: 0.9, angoloMassimo: 0.45, gas: 1.0 },
            controlloVolo: { beccheggio: 1.9, laterale: 5.0, angoloMassimo: 0.55, atterraggioDuro: 0.5 }
        };
        this.profiloEffetti = {
            pattini: [[-0.12, 0.02, -0.92], [0.12, 0.02, -0.92]],
            coda: [0.13, 0.7, -0.75],
            muso: [0, 1.0, 0.62]
        };

        this.radice = new BABYLON.TransformNode('BlitzenMX_' + (BlitzenMX._conta = (BlitzenMX._conta || 0) + 1), scena);
        this.nodoPiega = new BABYLON.TransformNode(this.radice.name + '_Piega', scena);
        this.nodoPiega.parent = this.radice;
        this.nodoImpennata = new BABYLON.TransformNode(this.radice.name + '_Impennata', scena);
        this.nodoImpennata.parent = this.nodoPiega;
        radiceGltf.parent = this.nodoImpennata;
        this.radiceGltf = radiceGltf;

        const mappa = {};
        for (const nodo of [radiceGltf, ...radiceGltf.getDescendants(false)]) {
            if (!(nodo.name in mappa)) mappa[nodo.name] = nodo;
        }
        this.nodi = mappa;
        const prendi = nome => {
            const n = mappa[nome];
            if (!n) console.warn('[BlitzenMX] nodo mancante:', nome);
            return n;
        };
        const meshDi = nodo => nodo ? [nodo, ...nodo.getChildMeshes(false)].filter(m => m.getTotalVertices && m.getTotalVertices() > 0) : [];

        radiceGltf.computeWorldMatrix(true);
        const perno = prendi('Perno_Impennata');
        const pos = perno ? perno.getAbsolutePosition().clone() : new BABYLON.Vector3(0, 0, -0.86);
        this.nodoImpennata.position.copyFrom(pos);
        radiceGltf.position.subtractInPlace(pos);

        this.sterzoNodo = prendi('Sterzo');
        this.ruote = ['Ruota_Traino', 'Ruota_Anteriore', 'Ruota_Posteriore', 'Ruota_Rialzo'].map(prendi).filter(Boolean);
        this._raggi = [0.115, 0.075, 0.075, 0.095];
        this.attacchi = {
            scarico: prendi('Attacco_Scarico'),
            sciaSX: prendi('Attacco_Scia_SX'),
            sciaDX: prendi('Attacco_Scia_DX')
        };
        this._basi = new Map();
        for (const n of [this.sterzoNodo, ...this.ruote]) {
            if (!n) continue;
            if (!n.rotationQuaternion) n.rotationQuaternion = BABYLON.Quaternion.FromEulerVector(n.rotation);
            this._basi.set(n, n.rotationQuaternion.clone());
        }

        const preparaLuce = mesh => {
            mesh.material = mesh.material.clone(mesh.material.name + '_' + mesh.uniqueId);
            mesh.material.emissiveIntensity = 1;
            return { mesh, materiale: mesh.material, valore: 1 };
        };
        this.fari = meshDi(prendi('Faro')).map(preparaLuce);
        this.stop = meshDi(prendi('Stop')).map(preparaLuce);
        this.lucine = Object.keys(mappa)
            .map(nome => ({ nome, m: /^Lucina_(\d+)_(\w+)$/.exec(nome) }))
            .filter(x => x.m)
            .sort((a, b) => Number(a.m[1]) - Number(b.m[1]))
            .map(x => Object.assign(preparaLuce(mappa[x.nome]), {
                colore: x.m[2], fase: Math.random() * Math.PI * 2, frequenza: 2 + Math.random() * 5
            }));
        this.coloriLucine = [...new Set(this.lucine.map(l => l.colore))];

        this._preparaCingolo();

        this.acceleratore = 0;
        this.giri = 0;
        this.turbina = 0;
        this.turbinaInnestata = false;
        this.fiamma = null;
        this.fase = this.opzioni.motoreAccesoAllAvvio ? 'acceso' : 'spento';
        this.tempoFase = 0;
        this.sterzo = 0;
        this.curva = 0;
        this._sterzoVisivo = 0;
        this.angoloSterzoAttuale = 0;
        this.deriva = 0;
        this.velocita = 0;
        this.statoFari = true;
        this.statoStop = false;
        this.modoLucine = 'inseguimento';
        this.impennata = 0;
        this.velImpennata = 0;
        this.caduta = 0;
        this.piegaAttuale = 0;
        this.inAria = false;
        this.alRibaltamento = null;
        this._tempo = 0;
        this._sCingolo = 0;
        this._angoloRuote = 0;
        this._posPrima = null;
        this._velMondo = BABYLON.Vector3.Zero();
        this.scalaFumo = 1;
        this.alInnesto = null;
        this.fumo = null;

        if (this.opzioni.bagliore) this._preparaBagliore();
        if (this.opzioni.luciReali) this._preparaLuciReali();
        if (this.opzioni.fumo) this._preparaFumo();

        if (this.opzioni.autoAggiorna) {
            this._osservatore = scena.onBeforeRenderObservable.add(() => {
                const scala = scena.scalaTempo === undefined ? 1 : scena.scalaTempo;
                this.aggiorna(scena.getEngine().getDeltaTime() / 1000 * scala);
            });
        }
        this.aggiorna(0);
    }

    _preparaCingolo() {
        // tasselli come istanze sottili che scorrono lungo il percorso salvato nel modello
        const nodo = this.nodi['Cingolo'];
        this.tassello = this.nodi['Cingolo_Tassello'];
        this.nastro = this.nodi['Cingolo_Nastro'];
        this._percorso = null;
        const extra = nodo && nodo.metadata && nodo.metadata.gltf && nodo.metadata.gltf.extras;
        if (!extra || !extra.percorso || !this.tassello) return;
        const d = typeof extra.percorso === 'string' ? JSON.parse(extra.percorso) : extra.percorso;
        const p = d.punti, n = p.length / 4;
        const cum = new Float32Array(n + 1);
        for (let i = 1; i <= n; i++) {
            const a = (i - 1) * 4, b = (i % n) * 4;
            cum[i] = cum[i - 1] + Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]);
        }
        this._percorso = { p, n, cum, lunghezza: cum[n] };
        this._quantiTasselli = Math.floor(cum[n] / d.passo);
        this._matrici = new Float32Array(this._quantiTasselli * 16);
        this.tassello.thinInstanceSetBuffer('matrix', this._matrici, 16, false);
        this.tassello.alwaysSelectAsActiveMesh = true;
        if (this.nastro && this.nastro.material) {
            this.nastro.material = this.nastro.material.clone(this.nastro.material.name + '_' + this.nastro.uniqueId);
            this._texNastro = this.nastro.material.albedoTexture || this.nastro.material.diffuseTexture || null;
        }
        this._aggiornaCingolo();
    }

    _aggiornaCingolo() {
        // posa dei tasselli: punto, tangente e normale interpolati sul percorso (spazio glTF del nodo Cingolo)
        const P = this._percorso;
        if (!P) return;
        const { p, n, cum, lunghezza } = P;
        const m = this._matrici, passo = lunghezza / this._quantiTasselli;
        let j = 0;
        for (let k = 0; k < this._quantiTasselli; k++) {
            let s = (k * passo + this._sCingolo) % lunghezza;
            if (s < 0) s += lunghezza;
            if (k === 0 || s < cum[j]) j = 0;
            while (j < n - 1 && cum[j + 1] < s) j++;
            const t = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
            const a = j * 4, b = ((j + 1) % n) * 4;
            const L = p[a] + (p[b] - p[a]) * t, h = p[a + 1] + (p[b + 1] - p[a + 1]) * t;
            let nL = p[a + 2] + (p[b + 2] - p[a + 2]) * t, nh = p[a + 3] + (p[b + 3] - p[a + 3]) * t;
            const ln = Math.hypot(nL, nh) || 1; nL /= ln; nh /= ln;
            const tL = -nh, th = nL;
            const o = k * 16;
            m[o] = 1; m[o + 1] = 0; m[o + 2] = 0; m[o + 3] = 0;
            m[o + 4] = 0; m[o + 5] = nh; m[o + 6] = -nL; m[o + 7] = 0;
            m[o + 8] = 0; m[o + 9] = -th; m[o + 10] = tL; m[o + 11] = 0;
            m[o + 12] = 0; m[o + 13] = h; m[o + 14] = -L; m[o + 15] = 1;
        }
        this.tassello.thinInstanceBufferUpdated('matrix');
    }

    _preparaBagliore() {
        // glow layer condiviso tra le vetture, limitato alle mesh luminose
        const luminose = [...this.fari, ...this.stop, ...this.lucine].map(l => l.mesh);
        if (this.opzioni.strato) { this.strato = this.opzioni.strato; return; }
        let strato = this.scena.effectLayers && this.scena.effectLayers.find(s => s.name === 'BaglioreNoel');
        if (!strato) {
            strato = new BABYLON.GlowLayer('BaglioreNoel', this.scena, { mainTextureSamples: 2, blurKernelSize: 32 });
            strato.intensity = this.opzioni.intensitaBagliore;
        }
        luminose.forEach(m => strato.addIncludedOnlyMesh(m));
        this.strato = strato;
    }

    _preparaLuciReali() {
        // spot reale sul faro: costoso, solo sulla vettura del giocatore
        this.spot = this.fari.map(({ mesh }) => {
            const s = new BABYLON.SpotLight('Spot_' + mesh.name, new BABYLON.Vector3(0, 0.02, 0), new BABYLON.Vector3(0, 1, -0.1), 1.0, 2, this.scena);
            s.parent = mesh;
            s.diffuse = new BABYLON.Color3(1, 0.92, 0.75);
            s.range = 26;
            s.intensity = 0;
            return s;
        });
    }

    _preparaFumo() {
        // fumo leggero dello scarico, piu' denso in accelerazione
        const lato = 64;
        const tex = new BABYLON.DynamicTexture('FumoBlitzen', lato, this.scena, false);
        const ctx = tex.getContext();
        const grad = ctx.createRadialGradient(lato / 2, lato / 2, 0, lato / 2, lato / 2, lato / 2);
        grad.addColorStop(0, 'rgba(255,255,255,0.8)');
        grad.addColorStop(0.5, 'rgba(230,230,230,0.28)');
        grad.addColorStop(1, 'rgba(220,220,220,0)');
        ctx.fillStyle = grad; ctx.fillRect(0, 0, lato, lato);
        tex.hasAlpha = true; tex.update();
        const ps = new BABYLON.ParticleSystem('Fumo_' + this.radice.name, 160, this.scena);
        ps.particleTexture = tex;
        ps.emitter = new BABYLON.Vector3();
        ps.minEmitBox = ps.maxEmitBox = BABYLON.Vector3.Zero();
        ps.color1 = new BABYLON.Color4(0.6, 0.6, 0.64, 0.35);
        ps.color2 = new BABYLON.Color4(0.5, 0.5, 0.54, 0.28);
        ps.colorDead = new BABYLON.Color4(0.85, 0.85, 0.9, 0);
        ps.minSize = 0.06; ps.maxSize = 0.16;
        ps.minLifeTime = 0.3; ps.maxLifeTime = 0.8;
        ps.minEmitPower = 0.8; ps.maxEmitPower = 1.8;
        ps.gravity = new BABYLON.Vector3(0, 0.6, 0);
        ps.addSizeGradient(0, 0.2); ps.addSizeGradient(1, 1.0);
        ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
        ps.emitRate = 0;
        ps.start();
        this.fumo = ps;
    }

    impostaAcceleratore(valore) { this.acceleratore = Math.min(1, Math.max(0, valore)); }

    impostaSterzo(valore) { this.sterzo = Math.min(1, Math.max(-1, valore)); }

    impostaVelocita(metriAlSecondo) { this.velocita = metriAlSecondo; }

    get motoreAcceso() { return this.fase !== 'spento'; }

    accendiMotore() {
        // avviamento con la pedivella
        if (this.fase === 'spento') { this.fase = 'avviamento'; this.tempoFase = 0; }
    }

    spegniMotore() {
        // taglio dell'accensione
        this.fase = 'spento';
        this.tempoFase = 0;
    }

    impostaFari(acceso) { this.statoFari = !!acceso; }

    impostaStop(attivo) { this.statoStop = !!attivo; }

    impostaLucine(modo, luminosita) {
        // spente | fisse | respiro | alternate | inseguimento | scintillio | colori
        this.modoLucine = modo;
        if (typeof luminosita === 'number') this.opzioni.luminositaLucine = luminosita;
    }

    impostaLuciReali(attive) {
        // spot del faro creato o rimosso a caldo
        if (attive && !this.spot) this._preparaLuciReali();
        if (!attive && this.spot) { this.spot.forEach(s => s.dispose()); this.spot = null; }
    }

    impostaNeve() { }

    spinta() {
        // spinta normalizzata del motore, nulla durante la caduta
        return this.caduta > 0 ? 0 : this.giri * this.giri;
    }

    giriAlMinuto() {
        // monocilindrico: minimo 1600, fuorigiri 11500
        return Math.round(1600 + this.giri * 9900);
    }

    forzaExtra(vAvanti, gas, dt, parametri) {
        // spunto ai bassi: spinta aggiuntiva che cala con la velocita'
        if (this.caduta > 0 || this.fase !== 'acceso' || vAvanti < -0.5) return 0;
        const k = Math.max(0, 1 - Math.max(0, vAvanti) / this.opzioni.velocitaMassima);
        return this.opzioni.spuntoBasso * k * k * gas;
    }

    dinamica(guida, dt, c) {
        // impennata (gas la alza, il peso e il freno la chiudono, il pilota la tiene), ricaduta oltre il limite
        const o = this.opzioni.impennata, comandi = guida.comandi;
        let gas = this.fase === 'acceso' ? comandi.gas : 0;
        const freno = comandi.freno;
        this.inAria = !c.aTerra;
        if (this.caduta > 0) {
            this.caduta = Math.max(0, this.caduta - dt);
            this.velImpennata = 0;
            this.impennata = Math.max(0, this.impennata - dt * 3.5);
            return { sterzo: 0.35, spinta: 0, aria: 1.6, presa: 1.4 };
        }
        if (guida.assistito) {
            const curva = Math.abs(comandi.sterzo) > 0.3;
            const tetto = curva ? 0 : o.assistitoMassimo;
            gas *= Math.max(0, Math.min(1, (tetto - this.impennata) / 0.12 + 0.35));
        }
        if (c.aTerra && c.vA > -0.5) {
            const v = Math.max(0, c.vA);
            const spunto = Math.max(0, 1 - v / o.velocitaSpunto);
            const motore = gas * (o.motore + o.spunto * spunto * spunto) * (0.4 + 0.6 * this.giri);
            const peso = -o.gravita * Math.sin(o.equilibrio - this.impennata) / Math.sin(o.equilibrio);
            const pilota = -o.pilota * Math.max(0, this.impennata - o.comodo);
            const frena = -o.freno * freno * (this.impennata > 0.005 ? 1 : 0);
            const acc = motore + peso + pilota + frena - o.smorzamento * this.velImpennata;
            this.velImpennata += acc * dt;
            this.impennata += this.velImpennata * dt;
            if (this.impennata <= 0) {
                if (this.velImpennata < -2.2) guida._sospV = (guida._sospV || 0) - Math.min(0.9, -this.velImpennata * 0.12);
                this.impennata = 0;
                this.velImpennata = Math.max(0, this.velImpennata) * 0;
            }
            if (this.impennata > o.limite) {
                this.caduta = this.opzioni.durataCaduta;
                this.impennata = o.limite;
                if (this.alRibaltamento) this.alRibaltamento();
                return { sterzo: 0.35, spinta: 0, aria: 1.6, presa: 1.4, frenaDi: 0.5 };
            }
        } else {
            this.velImpennata = 0;
            this.impennata = Math.max(0, this.impennata - dt * 2.2);
        }
        const k = Math.min(1, Math.sin(Math.min(this.impennata, o.equilibrio)) / Math.sin(o.equilibrio));
        return { sterzo: 1 - 0.62 * k, spinta: c.aTerra ? 1 : 0, aria: 1 - 0.08 * Math.min(1, this.impennata / 0.3), presa: 1 - 0.15 * k };
    }

    valoriReplay() {
        // due valori registrati dal replay: impennata e caduta
        return [this.impennata, this.caduta];
    }

    applicaReplay(impennata, caduta) {
        // stato ricostruito in moviola
        this.impennata = impennata;
        this.caduta = caduta;
    }

    _deriva(dt) {
        // angolo tra muso e traiettoria ricavato dal moto della radice (vale anche nel replay)
        const V = BABYLON.Vector3;
        const M = this.radice.computeWorldMatrix(true);
        const pos = this.radice.getAbsolutePosition();
        if (this._posPrima && dt > 0) {
            const salto = V.Distance(pos, this._posPrima);
            if (salto > 6) this._velMondo.setAll(0);
            else this._velMondo = V.Lerp(this._velMondo, pos.subtract(this._posPrima).scale(1 / dt), 0.35);
        }
        this._posPrima = pos.clone();
        const avanti = V.TransformNormal(V.Forward(), M).normalize();
        const destra = V.TransformNormal(V.Right(), M).normalize();
        const vA = V.Dot(this._velMondo, avanti), vL = V.Dot(this._velMondo, destra);
        const obiettivo = Math.abs(vA) > 3 ? Math.atan2(vL, Math.abs(vA)) : 0;
        if (dt > 0) this.deriva += (obiettivo - this.deriva) * (1 - Math.exp(-dt / 0.08));
    }

    aggiorna(dt) {
        // da chiamare a ogni frame se autoAggiorna e' false
        dt = Math.min(Math.max(dt, 0), 0.1);
        this._tempo += dt;
        const o = this.opzioni, t = this._tempo;
        const lisciato = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

        this.tempoFase += dt;
        if (this.fase === 'avviamento' && this.tempoFase >= o.durataAvviamento) {
            this.fase = 'acceso';
            this.tempoFase = 0;
            if (this.fumo) this.fumo.manualEmitCount = Math.round(14 * this.scalaFumo);
        }
        let obiettivo = 0;
        if (this.fase === 'acceso') obiettivo = Math.max(o.minimo, this.caduta > 0 ? o.minimo : this.acceleratore);
        else if (this.fase === 'avviamento') obiettivo = 0.1 + 0.08 * Math.sin(t * 40);
        const tau = this.fase === 'avviamento' ? 0.15 : (obiettivo > this.giri ? o.inerziaSalita : o.inerziaDiscesa);
        if (dt > 0) this.giri += (obiettivo - this.giri) * (1 - Math.exp(-dt / tau));

        this._deriva(dt);
        const v = this.velocita;

        this._sterzoVisivo += (this.sterzo - this._sterzoVisivo) * (1 - Math.exp(-dt / 0.07));
        this.curva = this._sterzoVisivo;
        const kd = lisciato(0.08, 0.22, Math.abs(this.deriva)) * lisciato(6, 12, Math.abs(v));
        const controsterzo = Math.max(-0.5, Math.min(0.5, this.deriva * 0.8));
        const obiettivoSterzo = this._sterzoVisivo * o.angoloSterzo * (1 - kd) + controsterzo * kd;
        this.angoloSterzoAttuale += (obiettivoSterzo - this.angoloSterzoAttuale) * (1 - Math.exp(-dt / 0.06));
        if (this.sterzoNodo) {
            this._basi.get(this.sterzoNodo).multiplyToRef(
                BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Y, -this.angoloSterzoAttuale), this.sterzoNodo.rotationQuaternion);
        }

        const efficacia = Math.min(1, Math.abs(v) / 6) * (1 - 0.3 * Math.min(1, Math.abs(v) / 42));
        const imbardata = this._sterzoVisivo * 1.9 * efficacia;
        const kImp = Math.min(1, this.impennata / 0.5);
        let piega = Math.atan(Math.abs(v) * imbardata / 9.81) * (1 - 0.55 * kImp) + this.deriva * 0.5 * Math.min(1, Math.abs(v) / 15);
        if (this.caduta > 0) piega += Math.sin(t * 13) * 0.08 * Math.min(1, this.caduta);
        piega = Math.max(-o.piegaMassima, Math.min(o.piegaMassima, piega));
        this.piegaAttuale += (piega - this.piegaAttuale) * (1 - Math.exp(-dt / 0.14));
        this.nodoPiega.rotation.z = -this.piegaAttuale;
        this.nodoImpennata.rotation.x = -this.impennata;

        const passo = v * dt;
        this._sCingolo = (this._sCingolo - passo * 1.0) % 1000;
        if (this._percorso && dt > 0) this._aggiornaCingolo();
        if (this._texNastro) this._texNastro.vOffset = (this._texNastro.vOffset + passo / 0.25) % 1;
        this._angoloRuote = (this._angoloRuote + passo) % 1000;
        this.ruote.forEach((r, i) => {
            this._basi.get(r).multiplyToRef(BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Y, -this._angoloRuote / this._raggi[i]), r.rotationQuaternion);
        });

        const valoreFari = this.statoFari ? 1.0 : 0.0;
        this.fari.forEach(l => { l.materiale.emissiveIntensity = valoreFari; });
        if (this.spot) this.spot.forEach(s => { s.intensity = valoreFari * 2.2; });
        const valoreStop = this.statoStop ? 1.6 : (this.statoFari ? 0.35 : 0.0);
        this.stop.forEach(l => { l.materiale.emissiveIntensity = valoreStop; });
        this._aggiornaLucine(t);
        this._aggiornaFumo();
    }

    _aggiornaFumo() {
        // posizione e densita' del fumo dallo scarico
        const a = this.attacchi.scarico;
        if (!this.fumo || !a) return;
        const mondo = a.getWorldMatrix();
        const dir = BABYLON.Vector3.TransformNormal(BABYLON.Axis.Y, mondo).normalize();
        BABYLON.Vector3.TransformCoordinatesToRef(BABYLON.Vector3.Zero(), mondo, this.fumo.emitter);
        this.fumo.direction1 = dir.scale(1.2).add(new BABYLON.Vector3(-0.15, 0.3, -0.15));
        this.fumo.direction2 = dir.scale(2.0).add(new BABYLON.Vector3(0.15, 0.6, 0.15));
        this.fumo.emitRate = this.fase === 'acceso' ? (3 + this.giri * this.acceleratore * 26) * this.scalaFumo : 0;
    }

    _aggiornaLucine(t) {
        // pattern delle lucine natalizie sul portapacchi, l'inseguimento accelera coi giri
        const n = this.lucine.length, lum = this.opzioni.luminositaLucine, modo = this.modoLucine;
        const velocitaOnda = 0.8 + this.giri * 4;
        const gruppo = Math.floor(t * 1.6) % Math.max(1, this.coloriLucine.length);
        for (let i = 0; i < n; i++) {
            const l = this.lucine[i];
            let v;
            switch (modo) {
                case 'spente': v = 0; break;
                case 'fisse': v = 1; break;
                case 'respiro': v = 0.55 + 0.45 * Math.sin(t * 2.2); break;
                case 'alternate': v = (i % 2) === (Math.floor(t * 2) % 2) ? 1 : 0.08; break;
                case 'scintillio': v = 0.25 + 0.75 * Math.pow(Math.max(0, Math.sin(t * l.frequenza + l.fase)), 3); break;
                case 'colori': v = l.colore === this.coloriLucine[gruppo] ? 1 : 0.1; break;
                default: {
                    const onda = Math.cos(Math.PI * 2 * (i / 7 - t * velocitaOnda * 0.25));
                    v = 0.12 + 0.88 * Math.pow(Math.max(0, onda), 6);
                }
            }
            l.materiale.emissiveIntensity = v * lum;
        }
    }

    distruggi() {
        // rimozione completa dalla scena (il pilota, se ancora a bordo, va fatto scendere prima)
        if (this._osservatore) this.scena.onBeforeRenderObservable.remove(this._osservatore);
        if (this.fumo) this.fumo.dispose();
        if (this.spot) this.spot.forEach(s => s.dispose());
        if (this.strato && this.strato.name === 'BaglioreNoel') {
            [...this.fari, ...this.stop, ...this.lucine].forEach(l => this.strato.removeIncludedOnlyMesh(l.mesh));
        }
        this.radice.dispose(false, true);
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = BlitzenMX;
if (typeof window !== 'undefined') window.BlitzenMX = BlitzenMX;
