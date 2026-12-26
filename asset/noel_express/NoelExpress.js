/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * NoelExpress.js v1.3 - controller Babylon.js per noel_express_v1.1.glb
 */

class NoelExpress {

    static async carica(scena, cartella, file, opzioni = {}) {
        // import diretto del glb: un'istanza per chiamata
        const esito = await BABYLON.SceneLoader.ImportMeshAsync('', cartella, file, scena);
        esito.animationGroups.forEach(g => g.stop());
        return new NoelExpress(scena, esito.meshes[0], opzioni);
    }

    static async contenitore(scena, cartella, file) {
        // carica una volta sola il glb in un AssetContainer, per piu' slitte in gara
        return BABYLON.SceneLoader.LoadAssetContainerAsync(cartella, file, scena);
    }

    static daContenitore(scena, contenitore, opzioni = {}) {
        // istanza indipendente (materiali clonati) da un contenitore gia' caricato
        const voci = contenitore.instantiateModelsToScene(nome => nome, true, { doNotInstantiate: true });
        voci.animationGroups.forEach(g => g.stop());
        return new NoelExpress(scena, voci.rootNodes[0], opzioni);
    }

    constructor(scena, radiceGltf, opzioni = {}) {
        // mappatura dei nodi del modello e stato iniziale
        this.scena = scena;
        this.opzioni = Object.assign({
            autoAggiorna: true,
            bagliore: true,
            intensitaBagliore: 0.75,
            strato: null,
            luciReali: false,
            fumo: false,
            velocitaElica: 62,
            versoElica: 1,
            inerziaSalita: 0.55,
            inerziaDiscesa: 1.2,
            minimo: 0.12,
            raggioRuota: 0.12,
            angoloVolante: 2.2,
            motoreAccesoAllAvvio: true,
            durataAvviamento: 1.6,
            giriAvviamento: 0.055,
            luminositaLucine: 1.0
        }, opzioni);

        this.radice = new BABYLON.TransformNode('NoelExpress_' + (NoelExpress._conta = (NoelExpress._conta || 0) + 1), scena);
        radiceGltf.parent = this.radice;
        this.radiceGltf = radiceGltf;

        const mappa = {};
        for (const nodo of [radiceGltf, ...radiceGltf.getDescendants(false)]) {
            if (!(nodo.name in mappa)) mappa[nodo.name] = nodo;
        }
        this.nodi = mappa;
        const prendi = nome => {
            const n = mappa[nome];
            if (!n) console.warn('[NoelExpress] nodo mancante:', nome);
            return n;
        };
        const meshDi = nodo => nodo ? [nodo, ...nodo.getChildMeshes(false)].filter(m => m.getTotalVertices && m.getTotalVertices() > 0) : [];

        this.perno = prendi('Elica_Perno');
        this.pale = meshDi(prendi('Elica_Pale'));
        this.disco = meshDi(prendi('Elica_Disco'));
        this.motore = prendi('Motore');
        this.volante = prendi('Volante');
        this.ruote = [prendi('Ruota_SX'), prendi('Ruota_DX')].filter(Boolean);
        this.neve = meshDi(prendi('Neve'));
        this.attacchi = {
            scarico: prendi('Attacco_Scarico'),
            sciaSX: prendi('Attacco_Scia_SX'),
            sciaDX: prendi('Attacco_Scia_DX')
        };

        this._basi = new Map();
        for (const n of [this.perno, this.volante, ...this.ruote]) {
            if (!n) continue;
            if (!n.rotationQuaternion) n.rotationQuaternion = BABYLON.Quaternion.FromEulerVector(n.rotation);
            this._basi.set(n, n.rotationQuaternion.clone());
        }
        this._baseMotore = this.motore ? this.motore.position.clone() : null;

        const preparaLuce = mesh => {
            mesh.material = mesh.material.clone(mesh.material.name + '_' + mesh.uniqueId);
            mesh.material.emissiveIntensity = 1;
            return { mesh, materiale: mesh.material, valore: 1 };
        };
        this.fari = meshDi(prendi('Faro_SX')).concat(meshDi(prendi('Faro_DX'))).map(preparaLuce);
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
        this.fase = this.opzioni.motoreAccesoAllAvvio ? 'acceso' : 'spento';
        this.tempoFase = 0;
        this.sterzo = 0;
        this._sterzoVisivo = 0;
        this.velocita = 0;
        this.statoFari = true;
        this.statoStop = false;
        this.modoLucine = 'inseguimento';
        this._angoloElica = 0;
        this._angoloRuote = 0;
        this._tempo = 0;

        this.disco.forEach(m => { m.visibility = 0; m.isPickable = false; });
        this.scalaFumo = 1;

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

    _preparaBagliore() {
        // glow layer condiviso tra le slitte, limitato alle mesh luminose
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
        // due spot reali sui fari: costosi, da usare solo sulla slitta del giocatore
        this.spot = this.fari.map(({ mesh }) => {
            const s = new BABYLON.SpotLight('Spot_' + mesh.name, new BABYLON.Vector3(0, 0.03, 0),
                new BABYLON.Vector3(0, 1, -0.12), 0.95, 2, this.scena);
            s.parent = mesh;
            s.diffuse = new BABYLON.Color3(1, 0.88, 0.6);
            s.range = 22;
            s.intensity = 0;
            return s;
        });
    }

    _preparaFumo() {
        // fumo dello scarico proporzionale ai giri, texture generata al volo
        const lato = 64;
        const tex = new BABYLON.DynamicTexture('FumoNoel', lato, this.scena, false);
        const ctx = tex.getContext();
        const grad = ctx.createRadialGradient(lato / 2, lato / 2, 0, lato / 2, lato / 2, lato / 2);
        grad.addColorStop(0, 'rgba(255,255,255,0.9)');
        grad.addColorStop(0.5, 'rgba(230,230,230,0.35)');
        grad.addColorStop(1, 'rgba(220,220,220,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, lato, lato);
        tex.hasAlpha = true;
        tex.update();
        const ps = new BABYLON.ParticleSystem('Fumo_' + this.radice.name, 220, this.scena);
        ps.particleTexture = tex;
        ps.emitter = new BABYLON.Vector3();
        ps.minEmitBox = ps.maxEmitBox = BABYLON.Vector3.Zero();
        ps.color1 = new BABYLON.Color4(0.55, 0.55, 0.58, 0.55);
        ps.color2 = new BABYLON.Color4(0.35, 0.35, 0.38, 0.45);
        ps.colorDead = new BABYLON.Color4(0.8, 0.8, 0.85, 0);
        ps.minSize = 0.08; ps.maxSize = 0.22;
        ps.minLifeTime = 0.5; ps.maxLifeTime = 1.3;
        ps.minEmitPower = 0.8; ps.maxEmitPower = 1.6;
        ps.gravity = new BABYLON.Vector3(0, 0.9, 0);
        ps.addSizeGradient(0, 0.1);
        ps.addSizeGradient(1, 0.6);
        ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
        ps.emitRate = 0;
        ps.start();
        this.fumo = ps;
    }


    impostaAcceleratore(valore) {
        // 0..1: richiesta di potenza, i giri la inseguono con inerzia
        this.acceleratore = Math.min(1, Math.max(0, valore));
    }

    impostaSterzo(valore) {
        // -1 sinistra .. 1 destra, solo visivo sul volante
        this.sterzo = Math.min(1, Math.max(-1, valore));
    }

    impostaVelocita(metriAlSecondo) {
        // velocita' del veicolo, fa girare le ruote posteriori
        this.velocita = metriAlSecondo;
    }

    get motoreAcceso() {
        // compatibilita' con la v1.0
        return this.fase !== 'spento';
    }

    accendiMotore() {
        // motorino di avviamento, poi il motore prende i giri
        if (this.fase === 'spento') { this.fase = 'avviamento'; this.tempoFase = 0; }
    }

    spegniMotore() {
        // taglio accensione: l'elica rallenta per inerzia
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
        // spot dei fari creati o rimossi a caldo (costano su tutti i materiali illuminati)
        if (attive && !this.spot) this._preparaLuciReali();
        if (!attive && this.spot) { this.spot.forEach(s => s.dispose()); this.spot = null; }
    }

    impostaNeve(visibile) { this.neve.forEach(m => m.setEnabled(!!visibile)); }

    spinta() {
        // spinta normalizzata 0..1, proporzionale al quadrato dei giri dell'elica
        return this.giri * this.giri;
    }

    giriAlMinuto() {
        // valore da cruscotto, 2400 giri al massimo
        return Math.round(this.giri * 2400);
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
            if (this.fumo) this.fumo.manualEmitCount = 35;
        }
        let obiettivo = 0, tau;
        if (this.fase === 'acceso') obiettivo = Math.max(o.minimo, this.acceleratore);
        else if (this.fase === 'avviamento') obiettivo = o.giriAvviamento;
        if (this.fase === 'avviamento') tau = 0.25;
        else tau = obiettivo > this.giri ? o.inerziaSalita : o.inerziaDiscesa;
        if (dt > 0) this.giri += (obiettivo - this.giri) * (1 - Math.exp(-dt / tau));

        if (this.perno) {
            this._angoloElica = (this._angoloElica + this.giri * o.velocitaElica * dt * o.versoElica) % (Math.PI * 2);
            this._basi.get(this.perno).multiplyToRef(
                BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Y, this._angoloElica), this.perno.rotationQuaternion);
        }
        const sfocatura = lisciato(0.3, 0.75, this.giri);
        this.pale.forEach(m => { m.visibility = 1 - 0.82 * sfocatura; });
        this.disco.forEach(m => { m.visibility = 0.92 * sfocatura; m.isVisible = sfocatura > 0.01; });

        if (this.motore && this._baseMotore) {
            const amp = this.fase === 'avviamento' ? 0.0035 : (this.fase === 'acceso' ? 0.0012 + 0.0032 * this.giri : 0);
            this.motore.position.set(
                this._baseMotore.x + Math.sin(t * 97) * amp,
                this._baseMotore.y + Math.sin(t * 131 + 1.3) * amp,
                this._baseMotore.z);
        }

        if (this.volante) {
            this._sterzoVisivo += (this.sterzo - this._sterzoVisivo) * (1 - Math.exp(-dt / 0.08));
            this._basi.get(this.volante).multiplyToRef(
                BABYLON.Quaternion.RotationAxis(BABYLON.Axis.Y, -this._sterzoVisivo * o.angoloVolante),
                this.volante.rotationQuaternion);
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

        if (this.fumo && this.attacchi.scarico) {
            const mondo = this.attacchi.scarico.getWorldMatrix();
            BABYLON.Vector3.TransformCoordinatesToRef(BABYLON.Vector3.Zero(), mondo, this.fumo.emitter);
            const dir = BABYLON.Vector3.TransformNormal(BABYLON.Axis.Y, mondo).normalize();
            this.fumo.direction1 = dir.add(new BABYLON.Vector3(-0.2, 0.5, -0.2));
            this.fumo.direction2 = dir.add(new BABYLON.Vector3(0.2, 0.9, 0.2));
            this.fumo.emitRate = this.fase === 'acceso' ? (8 + this.giri * this.giri * 90) * this.scalaFumo : 0;
        }
    }

    _aggiornaLucine(t) {
        // pattern delle lucine natalizie, l'inseguimento accelera con i giri
        const n = this.lucine.length;
        const lum = this.opzioni.luminositaLucine;
        const modo = this.modoLucine;
        const velocitaOnda = 0.8 + this.giri * 5.5;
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
        // rimozione completa dalla scena
        if (this._osservatore) this.scena.onBeforeRenderObservable.remove(this._osservatore);
        if (this.fumo) { this.fumo.dispose(); }
        if (this.spot) this.spot.forEach(s => s.dispose());
        if (this.strato && this.strato.name === 'BaglioreNoel') {
            [...this.fari, ...this.stop, ...this.lucine].forEach(l => this.strato.removeIncludedOnlyMesh(l.mesh));
        }
        this.radice.dispose(false, true);
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = NoelExpress;
if (typeof window !== 'undefined') window.NoelExpress = NoelExpress;
