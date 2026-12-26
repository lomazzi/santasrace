/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * CatsExpress.js v1.1 - controller Babylon.js per cats_express_v1.0.glb
 * trazione sulle ruote, turbina che si innesta oltre i 100 km/h con fiammata, sci in controsterzo nelle derapate
 */

class CatsExpress {

    static async carica(scena, cartella, file, opzioni = {}) {
        // import diretto del glb: un'istanza per chiamata
        const esito = await BABYLON.SceneLoader.ImportMeshAsync('', cartella, file, scena);
        esito.animationGroups.forEach(g => g.stop());
        return new CatsExpress(scena, esito.meshes[0], opzioni);
    }

    constructor(scena, radiceGltf, opzioni = {}) {
        // mappatura dei nodi del modello, fiamma procedurale e stato iniziale
        this.scena = scena;
        this.nome = "CAT'S EXPRESS";
        this.opzioni = Object.assign({
            autoAggiorna: true,
            bagliore: true,
            intensitaBagliore: 0.75,
            strato: null,
            luciReali: false,
            fumo: false,
            inerziaSalita: 0.45,
            inerziaDiscesa: 1.0,
            minimo: 0.1,
            raggioRuota: 0.30,
            angoloVolante: 2.2,
            angoloSci: 0.42,
            versoSci: -1,
            motoreAccesoAllAvvio: true,
            durataAvviamento: 1.2,
            luminositaLucine: 1.0,
            velocitaInnesto: 100 / 3.6,
            velocitaSgancio: 88 / 3.6,
            velocitaMassima: 221 / 3.6,
            forzaBoost: 3000,
            prontezzaTurbina: 0.3,
            rilascioTurbina: 0.7,
            gasInnesto: 0.35
        }, opzioni);

        this.profiloGuida = {
            massa: 230,
            forzaMassima: 1700,
            resistenzaAria: 0.68,
            aderenzaLaterale: 6.0,
            derapataSopra: 45,
            sterzataMassima: 1.7,
            prontezzaSterzo: 7,
            derapata: { soglia: 11, sterzoMinimo: 0.35, aderenza: 0.5, sovrasterzo: 1.25, controsterzo: 1.6, conserva: 0.4, angoloMassimo: 0.55 }
        };
        this.profiloEffetti = {
            pattini: [[-0.5, 0.02, -0.7], [0.5, 0.02, -0.7]],
            coda: [0, 0.4, -1.35],
            muso: [0, 1.38, 0.40]
        };

        this.radice = new BABYLON.TransformNode('CatsExpress_' + (CatsExpress._conta = (CatsExpress._conta || 0) + 1), scena);
        radiceGltf.parent = this.radice;
        this.radiceGltf = radiceGltf;

        const mappa = {};
        for (const nodo of [radiceGltf, ...radiceGltf.getDescendants(false)]) {
            if (!(nodo.name in mappa)) mappa[nodo.name] = nodo;
        }
        this.nodi = mappa;
        const prendi = nome => {
            const n = mappa[nome];
            if (!n) console.warn('[CatsExpress] nodo mancante:', nome);
            return n;
        };
        const meshDi = nodo => nodo ? [nodo, ...nodo.getChildMeshes(false)].filter(m => m.getTotalVertices && m.getTotalVertices() > 0) : [];

        this.perno = prendi('Turbina_Perno');
        this.volante = prendi('Volante');
        this.ruote = [prendi('Ruota_SX'), prendi('Ruota_DX')].filter(Boolean);
        this.sci = [prendi('Sci_SX'), prendi('Sci_DX')].filter(Boolean);
        this.neve = [];
        this.attacchi = {
            fiamma: prendi('Attacco_Fiamma'),
            scarico: prendi('Attacco_Fiamma'),
            sciaSX: prendi('Attacco_Scia_SX'),
            sciaDX: prendi('Attacco_Scia_DX')
        };

        this._basi = new Map();
        for (const n of [this.perno, this.volante, ...this.ruote, ...this.sci]) {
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
        this.stop = meshDi(prendi('Stop_SX')).concat(meshDi(prendi('Stop_DX'))).map(preparaLuce);
        this.lucine = Object.keys(mappa)
            .map(nome => ({ nome, m: /^Lucina_(\d+)_(\w+)$/.exec(nome) }))
            .filter(x => x.m)
            .sort((a, b) => Number(a.m[1]) - Number(b.m[1]))
            .map(x => Object.assign(preparaLuce(mappa[x.nome]), {
                colore: x.m[2],
                fase: Math.random() * Math.PI * 2,
                frequenza: 2 + Math.random() * 5
            }));
        this.coloriLucine = [...new Set(this.lucine.map(l => l.colore))];

        this.acceleratore = 0;
        this.giri = 0;
        this.turbina = 0;
        this.turbinaInnestata = false;
        this.fiammata = 0;
        this.fase = this.opzioni.motoreAccesoAllAvvio ? 'acceso' : 'spento';
        this.tempoFase = 0;
        this.sterzo = 0;
        this.curva = 0;
        this._sterzoVisivo = 0;
        this.angoloSciAttuale = 0;
        this.deriva = 0;
        this.velocita = 0;
        this.statoFari = true;
        this.statoStop = false;
        this.modoLucine = 'inseguimento';
        this._angoloRotore = 0;
        this._angoloRuote = 0;
        this._tempo = 0;
        this._posPrima = null;
        this._velMondo = BABYLON.Vector3.Zero();
        this.scalaFumo = 1;
        this.alInnesto = null;

        this._preparaFiamma();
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

    static _texture(scena, nome, disegna, lato = 64) {
        // texture dinamica condivisa per scena
        const chiave = '_tex' + nome;
        const esistente = CatsExpress[chiave];
        if (esistente && esistente.getScene() === scena && scena.textures.indexOf(esistente) >= 0) return esistente;
        const t = new BABYLON.DynamicTexture(nome, lato, scena, false);
        disegna(t.getContext(), lato);
        t.hasAlpha = true;
        t.update();
        CatsExpress[chiave] = t;
        return t;
    }

    _preparaFiamma() {
        // due coni additivi (alone arancio, nucleo azzurro), luce puntiforme e scintille
        const sc = this.scena, attacco = this.attacchi.fiamma;
        this.fiamma = null;
        if (!attacco) return;
        const sfumatura = CatsExpress._texture(sc, 'FiammaCats', (c, l) => {
            const g = c.createLinearGradient(0, 0, 0, l);
            g.addColorStop(0, 'rgba(255,255,255,0)');
            g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
            g.addColorStop(0.8, 'rgba(255,255,255,0.95)');
            g.addColorStop(1, 'rgba(255,255,255,1)');
            c.fillStyle = g; c.fillRect(0, 0, l, l);
        });
        const cono = (nome, base, colore) => {
            const m = BABYLON.MeshBuilder.CreateCylinder(nome, { height: 1, diameterTop: 0.01, diameterBottom: base, tessellation: 20, cap: BABYLON.Mesh.NO_CAP }, sc);
            m.bakeTransformIntoVertices(BABYLON.Matrix.Translation(0, 0.5, 0));
            const mat = new BABYLON.StandardMaterial(nome + '_mat', sc);
            mat.disableLighting = true;
            mat.emissiveColor = colore;
            mat.diffuseColor = BABYLON.Color3.Black();
            mat.specularColor = BABYLON.Color3.Black();
            mat.opacityTexture = sfumatura;
            mat.alphaMode = BABYLON.Engine.ALPHA_ADD;
            mat.backFaceCulling = false;
            mat.disableDepthWrite = true;
            mat.fogEnabled = false;
            m.material = mat;
            m.parent = attacco;
            m.isPickable = false;
            m.setEnabled(false);
            return m;
        };
        this.fiamma = {
            alone: cono('Fiamma_Alone', 0.26, new BABYLON.Color3(1.0, 0.42, 0.08)),
            nucleo: cono('Fiamma_Nucleo', 0.12, new BABYLON.Color3(0.55, 0.75, 1.0)),
            luce: new BABYLON.PointLight('Luce_Fiamma', new BABYLON.Vector3(0, 0.35, 0), sc),
            scintille: null
        };
        this.fiamma.luce.parent = attacco;
        this.fiamma.luce.diffuse = new BABYLON.Color3(1, 0.5, 0.18);
        this.fiamma.luce.specular = new BABYLON.Color3(0.3, 0.15, 0.05);
        this.fiamma.luce.range = 5;
        this.fiamma.luce.intensity = 0;
        const bagliore = CatsExpress._texture(sc, 'ScintillaCats', (c, l) => {
            const g = c.createRadialGradient(l / 2, l / 2, 0, l / 2, l / 2, l / 2);
            g.addColorStop(0, 'rgba(255,255,255,1)');
            g.addColorStop(0.3, 'rgba(255,220,160,0.7)');
            g.addColorStop(1, 'rgba(255,140,40,0)');
            c.fillStyle = g; c.fillRect(0, 0, l, l);
        }, 32);
        const ps = new BABYLON.ParticleSystem('Scintille_' + this.radice.name, 260, sc);
        ps.particleTexture = bagliore;
        ps.emitter = new BABYLON.Vector3();
        ps.minEmitBox = new BABYLON.Vector3(-0.05, 0, -0.05);
        ps.maxEmitBox = new BABYLON.Vector3(0.05, 0, 0.05);
        ps.color1 = new BABYLON.Color4(1, 0.8, 0.4, 1);
        ps.color2 = new BABYLON.Color4(1, 0.45, 0.12, 1);
        ps.colorDead = new BABYLON.Color4(0.6, 0.1, 0.0, 0);
        ps.minSize = 0.04; ps.maxSize = 0.14;
        ps.minLifeTime = 0.12; ps.maxLifeTime = 0.38;
        ps.minEmitPower = 4; ps.maxEmitPower = 9;
        ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_ADD;
        ps.gravity = new BABYLON.Vector3(0, 1.5, 0);
        ps.emitRate = 0;
        ps.start();
        this.fiamma.scintille = ps;
        this.fumo = null;
    }

    _preparaBagliore() {
        // glow layer condiviso tra le vetture, limitato alle mesh luminose
        const luminose = [...this.fari, ...this.stop, ...this.lucine].map(l => l.mesh);
        if (this.opzioni.strato) {
            this.strato = this.opzioni.strato;
            return;
        }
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
            const s = new BABYLON.SpotLight('Spot_' + mesh.name, new BABYLON.Vector3(0, 0.03, 0),
                new BABYLON.Vector3(0, 1, -0.12), 1.0, 2, this.scena);
            s.parent = mesh;
            s.diffuse = new BABYLON.Color3(1, 0.88, 0.6);
            s.range = 24;
            s.intensity = 0;
            return s;
        });
    }

    _preparaFumo() {
        // aria calda e fumo chiaro della turbina, piu' denso alla fiammata
        const lato = 64;
        const tex = new BABYLON.DynamicTexture('FumoCats', lato, this.scena, false);
        const ctx = tex.getContext();
        const grad = ctx.createRadialGradient(lato / 2, lato / 2, 0, lato / 2, lato / 2, lato / 2);
        grad.addColorStop(0, 'rgba(255,255,255,0.85)');
        grad.addColorStop(0.5, 'rgba(235,235,235,0.3)');
        grad.addColorStop(1, 'rgba(220,220,220,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, lato, lato);
        tex.hasAlpha = true;
        tex.update();
        const ps = new BABYLON.ParticleSystem('Fumo_' + this.radice.name, 200, this.scena);
        ps.particleTexture = tex;
        ps.emitter = new BABYLON.Vector3();
        ps.minEmitBox = ps.maxEmitBox = BABYLON.Vector3.Zero();
        ps.color1 = new BABYLON.Color4(0.62, 0.62, 0.66, 0.4);
        ps.color2 = new BABYLON.Color4(0.48, 0.48, 0.52, 0.32);
        ps.colorDead = new BABYLON.Color4(0.85, 0.85, 0.9, 0);
        ps.minSize = 0.1; ps.maxSize = 0.26;
        ps.minLifeTime = 0.4; ps.maxLifeTime = 1.1;
        ps.minEmitPower = 1.2; ps.maxEmitPower = 2.4;
        ps.gravity = new BABYLON.Vector3(0, 0.7, 0);
        ps.addSizeGradient(0, 0.15);
        ps.addSizeGradient(1, 0.9);
        ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
        ps.emitRate = 0;
        ps.start();
        this.fumo = ps;
    }

    impostaAcceleratore(valore) {
        // 0..1: richiesta di potenza
        this.acceleratore = Math.min(1, Math.max(0, valore));
    }

    impostaSterzo(valore) {
        // -1 sinistra .. 1 destra
        this.sterzo = Math.min(1, Math.max(-1, valore));
    }

    impostaVelocita(metriAlSecondo) {
        // velocita' in avanti del veicolo
        this.velocita = metriAlSecondo;
    }

    get motoreAcceso() {
        // stesso significato della Noel Express
        return this.fase !== 'spento';
    }

    accendiMotore() {
        // avviamento, poi la trazione prende i giri
        if (this.fase === 'spento') { this.fase = 'avviamento'; this.tempoFase = 0; }
    }

    spegniMotore() {
        // taglio: turbina e ruote rallentano per inerzia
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
        // spinta normalizzata della trazione sulle ruote
        return this.giri * this.giri;
    }

    giriAlMinuto() {
        // valore da cruscotto: la turbina sale fino a 42000 giri
        return Math.round(this.giri * 6000 + this.turbina * 36000);
    }

    forzaExtra(vAvanti, gas, dt, parametri) {
        // spinta della turbina in newton: tiene la velocita' massima e aggiunge un boost che cala avvicinandosi
        if (this.turbina < 0.01 || vAvanti <= 0) return 0;
        const o = this.opzioni, p = parametri || {};
        const attrito = (p.attritoNeve || 0.03) * (p.massa || 230) * 9.81;
        const tenuta = Math.max(0, (p.resistenzaAria || 0.68) * o.velocitaMassima * o.velocitaMassima + attrito - (p.forzaMassima || 1700));
        const corsa = Math.max(0, Math.min(1, (o.velocitaMassima - vAvanti) / (o.velocitaMassima - o.velocitaInnesto)));
        const boost = o.forzaBoost * Math.pow(corsa, 0.6) * (1 + this.fiammata * 0.35);
        return (tenuta + boost) * this.turbina * Math.min(1, gas / 0.6);
    }

    _turbina(dt) {
        // innesto oltre i 100 km/h con gas, sgancio sotto gli 88: rotore, fiammata e richiamo per il suono
        const o = this.opzioni;
        const v = this.velocita;
        const potrebbe = this.fase === 'acceso' && this.acceleratore >= o.gasInnesto;
        const innesto = potrebbe && (this.turbinaInnestata ? v > o.velocitaSgancio : v >= o.velocitaInnesto);
        if (innesto && !this.turbinaInnestata) {
            this.fiammata = 1;
            if (this.fumo) this.fumo.manualEmitCount = Math.round(40 * this.scalaFumo);
            if (this.fiamma && this.fiamma.scintille) this.fiamma.scintille.manualEmitCount = Math.round(90 * this.scalaFumo);
            if (this.alInnesto) this.alInnesto(true);
        } else if (!innesto && this.turbinaInnestata && this.alInnesto) this.alInnesto(false);
        this.turbinaInnestata = innesto;
        const obiettivo = innesto ? Math.max(0.55, this.acceleratore) : 0;
        const tau = obiettivo > this.turbina ? o.prontezzaTurbina : o.rilascioTurbina;
        if (dt > 0) this.turbina += (obiettivo - this.turbina) * (1 - Math.exp(-dt / tau));
        this.fiammata = Math.max(0, this.fiammata - dt / 0.7);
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
        const o = this.opzioni;
        const t = this._tempo;
        const lisciato = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

        this.tempoFase += dt;
        if (this.fase === 'avviamento' && this.tempoFase >= o.durataAvviamento) {
            this.fase = 'acceso';
            this.tempoFase = 0;
            if (this.fumo) this.fumo.manualEmitCount = 20;
        }
        let obiettivo = 0, tau;
        if (this.fase === 'acceso') obiettivo = Math.max(o.minimo, this.acceleratore);
        else if (this.fase === 'avviamento') obiettivo = 0.08;
        tau = this.fase === 'avviamento' ? 0.25 : (obiettivo > this.giri ? o.inerziaSalita : o.inerziaDiscesa);
        if (dt > 0) this.giri += (obiettivo - this.giri) * (1 - Math.exp(-dt / tau));

        this._turbina(dt);
        this._deriva(dt);

        if (this.perno) {
            const giriRotore = (this.fase === 'spento' ? 0 : 4 + this.giri * 14) + this.turbina * 95;
            this._angoloRotore = (this._angoloRotore + giriRotore * dt) % (Math.PI * 2);
            this._basi.get(this.perno).multiplyToRef(
                BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Y, this._angoloRotore), this.perno.rotationQuaternion);
        }

        this._sterzoVisivo += (this.sterzo - this._sterzoVisivo) * (1 - Math.exp(-dt / 0.08));
        this.curva = this._sterzoVisivo;
        const k = lisciato(0.07, 0.2, Math.abs(this.deriva)) * lisciato(6, 12, Math.abs(this.velocita));
        const controsterzo = Math.max(-0.6, Math.min(0.6, this.deriva));
        const obiettivoSci = this._sterzoVisivo * o.angoloSci * (1 - k) + controsterzo * k;
        this.angoloSciAttuale += (obiettivoSci - this.angoloSciAttuale) * (1 - Math.exp(-dt / 0.06));
        for (const n of this.sci) {
            this._basi.get(n).multiplyToRef(
                BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Y, this.angoloSciAttuale * o.versoSci), n.rotationQuaternion);
        }
        if (this.volante) {
            const giro = Math.max(-1, Math.min(1, this.angoloSciAttuale / o.angoloSci));
            this._basi.get(this.volante).multiplyToRef(
                BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Y, -giro * o.angoloVolante), this.volante.rotationQuaternion);
        }

        this._angoloRuote = (this._angoloRuote + this.velocita / o.raggioRuota * dt) % (Math.PI * 2);
        for (const r of this.ruote) {
            this._basi.get(r).multiplyToRef(
                BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Y, this._angoloRuote), r.rotationQuaternion);
        }

        const valoreFari = this.statoFari ? 1.0 : 0.0;
        this.fari.forEach(l => { l.materiale.emissiveIntensity = valoreFari; });
        if (this.spot) this.spot.forEach(s => { s.intensity = valoreFari * 2.2; });
        const valoreStop = this.statoStop ? 1.6 : (this.statoFari ? 0.35 : 0.0);
        this.stop.forEach(l => { l.materiale.emissiveIntensity = valoreStop; });

        this._aggiornaLucine(t);
        this._aggiornaFiamma(t);
    }

    _aggiornaFiamma(t) {
        // lunghezza e tremolio della fiamma, luce e scintille proporzionali alla turbina
        const f = this.fiamma;
        if (!f) return;
        const forza = Math.pow(this.turbina, 1.3) + this.fiammata * 0.9;
        const acceso = forza > 0.02;
        f.alone.setEnabled(acceso);
        f.nucleo.setEnabled(acceso);
        if (acceso) {
            const tremolio = 1 + 0.14 * Math.sin(t * 61) + 0.09 * Math.sin(t * 97 + 1.3) + 0.06 * Math.sin(t * 173);
            const lungo = (0.35 + 1.15 * forza) * tremolio;
            const largo = 0.75 + 0.35 * Math.min(1, forza) + 0.25 * this.fiammata;
            f.alone.scaling.set(largo, lungo, largo);
            f.nucleo.scaling.set(0.9 + 0.2 * forza, lungo * 0.55, 0.9 + 0.2 * forza);
            f.alone.visibility = Math.min(1, 0.35 + forza * 0.7);
            f.nucleo.visibility = Math.min(1, 0.4 + forza * 0.6);
        }
        f.luce.intensity = Math.min(1.1, forza * 0.8) * (1 + 0.15 * Math.sin(t * 71));
        const attacco = this.attacchi.fiamma;
        if (attacco && (f.scintille || this.fumo)) {
            const mondo = attacco.getWorldMatrix();
            const dir = BABYLON.Vector3.TransformNormal(BABYLON.Axis.Y, mondo).normalize();
            if (f.scintille) {
                BABYLON.Vector3.TransformCoordinatesToRef(BABYLON.Vector3.Zero(), mondo, f.scintille.emitter);
                f.scintille.direction1 = dir.add(new BABYLON.Vector3(-0.25, 0.1, -0.25));
                f.scintille.direction2 = dir.add(new BABYLON.Vector3(0.25, 0.4, 0.25));
                f.scintille.emitRate = this.turbina > 0.1 ? (20 + this.turbina * 110) * this.scalaFumo : 0;
            }
            if (this.fumo) {
                BABYLON.Vector3.TransformCoordinatesToRef(new BABYLON.Vector3(0, 0.2, 0), mondo, this.fumo.emitter);
                this.fumo.direction1 = dir.scale(1.5).add(new BABYLON.Vector3(-0.2, 0.4, -0.2));
                this.fumo.direction2 = dir.scale(2.2).add(new BABYLON.Vector3(0.2, 0.8, 0.2));
                this.fumo.emitRate = this.fase === 'acceso' ? (4 + this.giri * 10 + this.turbina * 30) * this.scalaFumo : 0;
            }
        }
    }

    _aggiornaLucine(t) {
        // pattern delle lucine natalizie, l'inseguimento accelera con la turbina
        const n = this.lucine.length;
        const lum = this.opzioni.luminositaLucine;
        const modo = this.modoLucine;
        const velocitaOnda = 0.8 + this.giri * 3.5 + this.turbina * 6;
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
        if (this.fiamma) {
            // le texture della fiamma sono condivise con le altre Cat's Express in scena: si eliminano materiali e scintille ma non le texture
            this.fiamma.scintille && this.fiamma.scintille.dispose(false);
            this.fiamma.luce.dispose();
            [this.fiamma.alone, this.fiamma.nucleo].forEach(m => { if (m.material) m.material.dispose(false, false); m.material = null; });
        }
        if (this.spot) this.spot.forEach(s => s.dispose());
        if (this.strato && this.strato.name === 'BaglioreNoel') {
            [...this.fari, ...this.stop, ...this.lucine].forEach(l => this.strato.removeIncludedOnlyMesh(l.mesh));
        }
        this.radice.dispose(false, true);
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = CatsExpress;
if (typeof window !== 'undefined') window.CatsExpress = CatsExpress;
