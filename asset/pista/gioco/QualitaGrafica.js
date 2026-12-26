/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * QualitaGrafica.js v1.4 - livelli di qualita' grafica e ottimizzazioni prestazionali per Santa's Race
 * risorse aggiornabili a caldo (cambio di vettura o pilota)
 */

class QualitaGrafica {

    static get PRESET() {
        // valori dei quattro livelli; ogni chiave e' sovrascrivibile dall'utente
        return {
            bassa: {
                motore: 'webgl', antialias: false, risoluzione: 0.75, dprMassimo: 1.25, risoluzioneDinamica: true, limiteFps: 30,
                ombre: 'finta', bagliore: 0, luciReali: false, particelle: 0.3, lucinePista: false, distanzaVisiva: 280,
                anisotropia: 1, materialiSemplificati: true, effetti: 'nessuno', audioHrtf: false, influenzeOssa: 2, paesaggio: 0.35, effettiGara: 0
            },
            media: {
                motore: 'webgl', antialias: false, risoluzione: 0.85, dprMassimo: 1.5, risoluzioneDinamica: true, limiteFps: 60,
                ombre: 512, bagliore: 0.25, luciReali: false, particelle: 0.6, lucinePista: true, distanzaVisiva: 450,
                anisotropia: 4, materialiSemplificati: false, effetti: 'fxaa', audioHrtf: false, influenzeOssa: 4, paesaggio: 0.65, effettiGara: 1
            },
            alta: {
                motore: 'webgl', antialias: true, risoluzione: 1, dprMassimo: 2, risoluzioneDinamica: true, limiteFps: 60,
                ombre: 1024, bagliore: 0.5, luciReali: true, particelle: 1, lucinePista: true, distanzaVisiva: 800,
                anisotropia: 8, materialiSemplificati: false, effetti: 'nessuno', audioHrtf: true, influenzeOssa: 4, paesaggio: 1, effettiGara: 2
            },
            altissima: {
                motore: 'webgl', antialias: true, risoluzione: 1, dprMassimo: 3, risoluzioneDinamica: false, limiteFps: 0,
                ombre: 2048, bagliore: 0.5, luciReali: true, particelle: 1.4, lucinePista: true, distanzaVisiva: 1600,
                anisotropia: 16, materialiSemplificati: false, effetti: 'completi', audioHrtf: true, influenzeOssa: 4, paesaggio: 1, effettiGara: 2
            }
        };
    }

    static get VOCI() {
        // descrizione dei parametri per costruire il pannello di configurazione del gioco
        return [
            { chiave: 'risoluzione', etichetta: 'Risoluzione di rendering', tipo: 'scelta', valori: [[0.5, '50%'], [0.6, '60%'], [0.75, '75%'], [0.85, '85%'], [1, '100%']] },
            { chiave: 'dprMassimo', etichetta: 'Densita\' massima (schermi Retina/4K)', tipo: 'scelta', valori: [[1, '1x'], [1.25, '1,25x'], [1.5, '1,5x'], [2, '2x'], [3, 'nativa']] },
            { chiave: 'risoluzioneDinamica', etichetta: 'Risoluzione dinamica (mantiene gli fps)', tipo: 'si_no' },
            { chiave: 'limiteFps', etichetta: 'Limite fotogrammi', tipo: 'scelta', valori: [[30, '30 fps'], [60, '60 fps'], [0, 'nessuno']] },
            { chiave: 'ombre', etichetta: 'Ombre dei veicoli', tipo: 'scelta', valori: [['nessuna', 'nessuna'], ['finta', 'macchia (leggera)'], [512, '512'], [1024, '1024'], [2048, '2048']] },
            { chiave: 'bagliore', etichetta: 'Bagliore delle luci', tipo: 'scelta', valori: [[0, 'spento'], [0.25, 'leggero'], [0.5, 'pieno']] },
            { chiave: 'luciReali', etichetta: 'Fari che illuminano la pista', tipo: 'si_no' },
            { chiave: 'particelle', etichetta: 'Particelle (neve, fumo)', tipo: 'scelta', valori: [[0, 'nessuna'], [0.3, 'poche'], [0.6, 'medie'], [1, 'tutte'], [1.4, 'abbondanti']] },
            { chiave: 'lucinePista', etichetta: 'Lucine sulle staccionate', tipo: 'si_no' },
            { chiave: 'paesaggio', etichetta: 'Densita\' del paesaggio (boschi, decorazioni)', tipo: 'scelta', valori: [[0.2, 'minima'], [0.35, 'ridotta'], [0.65, 'normale'], [1, 'piena']] },
            { chiave: 'effettiGara', etichetta: 'Effetti di gara (neve, solchi, scossoni)', tipo: 'scelta', valori: [[0, 'essenziali'], [1, 'normali'], [2, 'completi']] },
            { chiave: 'distanzaVisiva', etichetta: 'Distanza visiva', tipo: 'scelta', valori: [[280, 'corta'], [450, 'media'], [800, 'lunga'], [1600, 'massima']] },
            { chiave: 'anisotropia', etichetta: 'Filtro texture', tipo: 'scelta', valori: [[1, 'bilineare'], [4, '4x'], [8, '8x'], [16, '16x']] },
            { chiave: 'materialiSemplificati', etichetta: 'Materiali semplificati', tipo: 'si_no' },
            { chiave: 'effetti', etichetta: 'Effetti di immagine', tipo: 'scelta', valori: [['nessuno', 'nessuno'], ['fxaa', 'antialias FXAA'], ['completi', 'completi']] },
            { chiave: 'audioHrtf', etichetta: 'Audio 3D binaurale', tipo: 'si_no' },
            { chiave: 'influenzeOssa', etichetta: 'Dettaglio animazione personaggi', tipo: 'scelta', valori: [[2, 'ridotto'], [4, 'pieno']] },
            { chiave: 'antialias', etichetta: 'Antialias MSAA', tipo: 'si_no', riavvio: true },
            { chiave: 'motore', etichetta: 'Motore grafico', tipo: 'scelta', valori: [['webgl', 'WebGL 2'], ['webgpu', 'WebGPU (sperimentale)']], riavvio: true }
        ];
    }

    static rileva() {
        // stima del livello adatto al dispositivo: gpu, memoria, processori, tipo di schermo
        const ua = navigator.userAgent || '';
        const mobile = (window.matchMedia && matchMedia('(pointer:coarse)').matches) || /Android|iPhone|iPad|Mobile/i.test(ua);
        const visore = /OculusBrowser|Quest|Pico|Vision Pro|Wolvic/i.test(ua);
        const nuclei = navigator.hardwareConcurrency || 4;
        const memoria = navigator.deviceMemory || 4;
        let gpu = '';
        try {
            const gl = document.createElement('canvas').getContext('webgl');
            const est = gl && gl.getExtension('WEBGL_debug_renderer_info');
            gpu = est ? String(gl.getParameter(est.UNMASKED_RENDERER_WEBGL)) : '';
        } catch (e) { gpu = ''; }
        const debole = /SwiftShader|llvmpipe|Mali-[GT]?[0-9]{1,2}\b|Mali-4|Adreno \(TM\) [3-5][0-9]{2}|PowerVR|Intel\(R\) HD Graphics [2-5]/i.test(gpu);
        if (debole || memoria <= 2 || nuclei <= 2) return 'bassa';
        if (visore) return 'media';
        if (mobile) return memoria >= 6 && nuclei >= 8 ? 'media' : 'bassa';
        if (/RTX|Radeon RX [6-9]|Apple M[1-9] (Pro|Max|Ultra)/i.test(gpu)) return 'altissima';
        return 'alta';
    }

    constructor(chiaveArchivio = 'santasrace.grafica') {
        // configurazione salvata nel browser: livello scelto + personalizzazioni
        this.chiave = chiaveArchivio;
        this.config = { preset: 'auto', personalizzate: {} };
        try {
            const salvata = JSON.parse(localStorage.getItem(this.chiave) || 'null');
            if (salvata && salvata.preset) this.config = Object.assign(this.config, salvata);
        } catch (e) { }
        this._ricalcola();
        this.scalaDinamica = 1;
        this.motoreAttivo = null;
        this.suggerimento = null;
        this._risorse = null;
    }

    _ricalcola() {
        // valori effettivi = livello + personalizzazioni
        this.livello = this.config.preset === 'auto' ? QualitaGrafica.rileva() : this.config.preset;
        this.valori = Object.assign({}, QualitaGrafica.PRESET[this.livello] || QualitaGrafica.PRESET.alta, this.config.personalizzate);
    }

    _salva() {
        // persistenza tra le sessioni
        try { localStorage.setItem(this.chiave, JSON.stringify(this.config)); } catch (e) { }
    }

    static async creaMotore(canvas, qualita) {
        // va chiamato prima di creare la scena: tipo di motore e antialias non cambiano a caldo
        const v = qualita.valori;
        const opzioni = {
            antialias: v.antialias, stencil: false, preserveDrawingBuffer: false, premultipliedAlpha: false,
            powerPreference: 'high-performance', doNotHandleContextLost: true, adaptToDeviceRatio: true
        };
        if (v.motore === 'webgpu' && navigator.gpu && BABYLON.WebGPUEngine) {
            try {
                if (await BABYLON.WebGPUEngine.IsSupportedAsync) {
                    const motore = new BABYLON.WebGPUEngine(canvas, opzioni);
                    await motore.initAsync();
                    qualita.motoreAttivo = 'webgpu';
                    return motore;
                }
            } catch (err) { console.warn('[QualitaGrafica] WebGPU non disponibile, uso WebGL:', err); }
        }
        qualita.motoreAttivo = 'webgl';
        return new BABYLON.Engine(canvas, v.antialias, opzioni, true);
    }

    collega(scena, risorse) {
        // risorse: { sole, pista, paesaggio, effetti, meteo, slitte:[], piloti:[], suoni:[], particelle:[] }
        this.scena = scena;
        this.motore = scena.getEngine();
        this._risorse = Object.assign({ slitte: [], piloti: [], suoni: [], particelle: [] }, risorse);
        this._fisse();
        this.applica();
        this._strumenti = new BABYLON.SceneInstrumentation(scena);
        this._strumenti.captureFrameTime = true;
        this._tCampione = 0; this._lenti = 0; this._veloci = 0;
        this._osservatoreFps = scena.onAfterRenderObservable.add(() => this._regolaDinamica());
        return this;
    }

    aggiornaRisorse(parziali) {
        // sostituisce vetture, piloti o suoni gia' collegati e riapplica tutto
        if (!this._risorse) return this;
        Object.assign(this._risorse, parziali);
        this.applica();
        return this;
    }

    dimentica(materiali) {
        // scorda le copie semplificate dei materiali di una vettura o di un pilota rimossi
        if (!this._cacheStandard) return;
        for (const m of materiali) {
            const std = this._cacheStandard.get(m);
            if (std) { std.dispose(); this._cacheStandard.delete(m); }
        }
    }

    _fisse() {
        // ottimizzazioni sempre attive: nessun picking, funzioni inutilizzate spente, materiali bloccati
        const sc = this.scena, r = this._risorse;
        sc.skipPointerMovePicking = true;
        sc.constantlyUpdateMeshUnderPointer = false;
        sc.pointerMovePredicate = () => false;
        sc.pointerDownPredicate = () => false;
        sc.pointerUpPredicate = () => false;
        sc.spritesEnabled = false;
        sc.lensFlaresEnabled = false;
        sc.probesEnabled = false;
        sc.proceduralTexturesEnabled = false;
        sc.collisionsEnabled = false;
        sc.meshes.forEach(m => { m.isPickable = false; });
        this._nuovaMesh = sc.onNewMeshAddedObservable.add(m => { m.isPickable = false; });
    }

    modificaMateriali(funzione) {
        // sblocca per un momento il controllo dei materiali, necessario quando si cambiano proprieta' strutturali
        const sc = this.scena, prima = sc.blockMaterialDirtyMechanism;
        sc.blockMaterialDirtyMechanism = false;
        try { funzione(); } finally { sc.blockMaterialDirtyMechanism = prima; }
    }

    usaPreset(nome) {
        // nuovo livello: azzera le personalizzazioni
        this.config = { preset: nome, personalizzate: {} };
        return this._cambia();
    }

    imposta(chiave, valore) {
        // singolo parametro personalizzato; restituisce true se serve ricaricare la pagina
        this.config.personalizzate[chiave] = valore;
        return this._cambia(chiave);
    }

    _cambia(chiave) {
        // ricalcolo, salvataggio, applicazione a caldo
        const motorePrima = this.motoreAttivo, aaPrima = this._aaApplicato;
        this._ricalcola();
        this._salva();
        if (this._risorse) this.applica();
        const riavvio = (this.valori.motore === 'webgpu') !== (motorePrima === 'webgpu') || this.valori.antialias !== aaPrima;
        return riavvio;
    }

    applica() {
        // applica tutti i parametri modificabili senza ricaricare
        const v = this.valori, sc = this.scena, r = this._risorse;
        if (this._aaApplicato === undefined) this._aaApplicato = v.antialias;
        this._aggiornaRisoluzione();
        this._scongela();
        this.modificaMateriali(() => {
            this._ombre(v.ombre);
            this._bagliore(v.bagliore);
            this._semplifica(v.materialiSemplificati);
            this._effetti(v.effetti);
        });
        r.slitte.forEach(s => {
            if (s.impostaLuciReali) s.impostaLuciReali(v.luciReali);
            s.scalaFumo = v.particelle;
        });
        r.particelle.forEach(ps => {
            if (ps._emissioneBase === undefined) ps._emissioneBase = ps.emitRate;
            ps.emitRate = ps._emissioneBase * v.particelle;
            if (v.particelle <= 0) ps.stop(); else if (!ps.isStarted()) ps.start();
        });
        if (r.pista) r.pista.mesh.filter(m => /Lucine_Pista/.test(m.name)).forEach(m => m.setEnabled(v.lucinePista));
        const cam = sc.activeCamera;
        if (cam) cam.maxZ = v.distanzaVisiva * 1.2;
        if (sc.fogMode !== BABYLON.Scene.FOGMODE_NONE) sc.fogDensity = 1.6 / v.distanzaVisiva;
        sc.textures.forEach(t => { if ('anisotropicFilteringLevel' in t) t.anisotropicFilteringLevel = v.anisotropia; });
        r.suoni.forEach(s => { if (s && s.panner) s.panner.panningModel = v.audioHrtf ? 'HRTF' : 'equalpower'; });
        r.piloti.forEach(p => p.mesh.forEach(m => { if (m.skeleton) m.numBoneInfluencers = v.influenzeOssa; }));
        if (r.paesaggio && r.paesaggio.applicaQualita) r.paesaggio.applicaQualita(v);
        if (r.effetti && r.effetti.applicaQualita) r.effetti.applicaQualita(v);
        if (r.meteo && r.meteo.applicaQualita) r.meteo.applicaQualita(v);
    }

    _scongela() {
        // i materiali congelati non ricalcolano le varianti: li sblocco e li ricongelo dopo qualche fotogramma
        const r = this._risorse, sc = this.scena;
        if (r.pista && r.pista.congela) r.pista.congela(false);
        r.piloti.forEach(p => p.mesh.forEach(m => m.material && m.material.unfreeze()));
        sc.blockMaterialDirtyMechanism = false;
        if (this._ricongela) sc.onAfterRenderObservable.remove(this._ricongela);
        let attesa = 45;
        this._ricongela = sc.onAfterRenderObservable.add(() => {
            if (--attesa > 0) return;
            if (r.pista && r.pista.congela) r.pista.congela(true);
            r.piloti.forEach(p => p.mesh.forEach(m => m.material && m.material.freeze()));
            sc.blockMaterialDirtyMechanism = true;
            sc.onAfterRenderObservable.remove(this._ricongela);
            this._ricongela = null;
        });
    }

    _aggiornaRisoluzione() {
        // densita' effettiva = min(dpr, dprMassimo) * risoluzione * scala dinamica
        const dpr = window.devicePixelRatio || 1, v = this.valori;
        const efficace = Math.max(0.35, Math.min(dpr, v.dprMassimo) * v.risoluzione * (v.risoluzioneDinamica ? this.scalaDinamica : 1));
        this.motore.setHardwareScalingLevel(1 / efficace);
    }

    _regolaDinamica() {
        // risoluzione dinamica con isteresi: scende subito se gli fps calano, risale piano
        const v = this.valori;
        this._tCampione += this.motore.getDeltaTime() / 1000;
        if (this._tCampione < 0.5) return;
        this._tCampione = 0;
        const fps = this.motore.getFps();
        const obiettivo = v.limiteFps === 30 ? 28 : 55;
        if (!v.risoluzioneDinamica) return;
        if (fps < obiettivo - 3) { this._lenti++; this._veloci = 0; }
        else if (fps >= obiettivo + (v.limiteFps === 30 ? 1 : 3)) { this._veloci++; this._lenti = 0; }
        else { this._lenti = 0; this._veloci = 0; }
        if (this._lenti >= 3 && this.scalaDinamica > 0.6) {
            this.scalaDinamica = Math.max(0.6, this.scalaDinamica - 0.1); this._lenti = 0; this._aggiornaRisoluzione();
        } else if (this._veloci >= 8 && this.scalaDinamica < 1) {
            this.scalaDinamica = Math.min(1, this.scalaDinamica + 0.05); this._veloci = 0; this._aggiornaRisoluzione();
        }
        if (this.scalaDinamica <= 0.6 && this._lenti >= 2) {
            const ordine = ['bassa', 'media', 'alta', 'altissima'];
            const i = ordine.indexOf(this.livello);
            this.suggerimento = i > 0 ? ordine[i - 1] : null;
        }
    }

    avviaCiclo(motore, scena) {
        // ciclo di rendering con limite di fps (beginFrame misura il tempo reale tra i fotogrammi disegnati)
        if (motore) this.motore = motore;
        if (scena) this.scena = scena;
        if (this._raf) cancelAnimationFrame(this._raf);
        let ultimo = 0;
        const passo = ora => {
            this._raf = requestAnimationFrame(passo);
            const limite = this.valori.limiteFps;
            if (limite > 0 && ora - ultimo < 1000 / limite - 2) return;
            ultimo = ora;
            this.motore.beginFrame();
            if (this.scena.activeCamera) this.scena.render();
            this.motore.endFrame();
        };
        this._raf = requestAnimationFrame(passo);
    }

    _mesheVeicoli() {
        // mesh che proiettano ombra: slitte e piloti
        const r = this._risorse, out = [];
        r.slitte.forEach(s => out.push(...s.radice.getChildMeshes(false).filter(m => m.getTotalVertices() > 0)));
        r.piloti.forEach(p => out.push(...p.mesh));
        return out;
    }

    _ombre(tipo) {
        // ombre vere con mappa di profondita' oppure macchia sotto la slitta
        const r = this._risorse, sc = this.scena;
        if (this._generatore) { this._generatore.dispose(); this._generatore = null; }
        if (this._seguiSole) { sc.onBeforeRenderObservable.remove(this._seguiSole); this._seguiSole = null; }
        if (this._seguiImpronte) { sc.onBeforeRenderObservable.remove(this._seguiImpronte); this._seguiImpronte = null; }
        (this._macchie || []).forEach(m => { if (m.material) m.material.dispose(); m.dispose(); });
        this._macchie = [];
        const riceventi = r.pista ? r.pista.mesh.filter(m => !/^Collisione/.test(m.name)) : [];
        const vere = typeof tipo === 'number';
        riceventi.forEach(m => { m.receiveShadows = vere; });
        if (vere && r.sole) {
            const g = new BABYLON.ShadowGenerator(tipo, r.sole);
            g.usePercentageCloserFiltering = true;
            g.filteringQuality = tipo >= 2048 ? BABYLON.ShadowGenerator.QUALITY_HIGH : (tipo >= 1024 ? BABYLON.ShadowGenerator.QUALITY_MEDIUM : BABYLON.ShadowGenerator.QUALITY_LOW);
            g.bias = 0.0015;
            this._mesheVeicoli().forEach(m => g.addShadowCaster(m, false));
            r.sole.autoUpdateExtends = true;
            this._generatore = g;
            const guida = r.slitte[0];
            if (guida) {
                this._seguiSole = sc.onBeforeRenderObservable.add(() => {
                    const p = guida.radice.getAbsolutePosition();
                    r.sole.position.copyFrom(p.subtract(r.sole.direction.normalizeToNew().scale(40)));
                });
            }
        }
        if (tipo !== 'nessuna') this._impronte(vere ? 0.42 : 0.62, vere ? 1 : 1.25);
    }

    static _textureImpronta(sc) {
        // rettangolo arrotondato sfumato: l'appoggio dei pattini sulla neve
        if (QualitaGrafica._texImpronta && QualitaGrafica._texImpronta.getScene() === sc) return QualitaGrafica._texImpronta;
        const t = new BABYLON.DynamicTexture('improntaOmbra', { width: 128, height: 256 }, sc, true);
        const c = t.getContext();
        c.clearRect(0, 0, 128, 256);
        const passi = 18;
        for (let k = 0; k < passi; k++) {
            const f = k / (passi - 1), margine = 4 + 40 * (1 - f), raggio = 10 + 30 * (1 - f);
            c.fillStyle = 'rgba(0,0,0,' + (0.07 + 0.05 * f).toFixed(3) + ')';
            c.beginPath();
            if (c.roundRect) c.roundRect(margine, margine, 128 - 2 * margine, 256 - 2 * margine, raggio);
            else c.rect(margine, margine, 128 - 2 * margine, 256 - 2 * margine);
            c.fill();
        }
        t.hasAlpha = true; t.update();
        t.wrapU = t.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
        QualitaGrafica._texImpronta = t;
        return t;
    }

    _impronte(opacita, scala) {
        // ombra di contatto posata sul terreno sotto ogni slitta, sfuma quando la slitta salta
        const r = this._risorse, sc = this.scena, V = BABYLON.Vector3;
        const tex = QualitaGrafica._textureImpronta(sc);
        const motore = sc.getPhysicsEngine && sc.getPhysicsEngine();
        const esito = new BABYLON.PhysicsRaycastResult();
        const elenco = r.slitte.map(s => {
            const piano = BABYLON.MeshBuilder.CreateGround('impronta_' + s.radice.name, { width: 1.3 * scala, height: 2.55 * scala }, sc);
            const mat = new BABYLON.StandardMaterial('impronta_' + s.radice.name, sc);
            mat.diffuseTexture = tex; mat.useAlphaFromDiffuseTexture = true; mat.alpha = opacita;
            mat.disableLighting = true; mat.emissiveColor = BABYLON.Color3.Black(); mat.specularColor = BABYLON.Color3.Black();
            mat.zOffset = -2; mat.backFaceCulling = false;
            piano.material = mat; piano.isPickable = false; piano.receiveShadows = false;
            piano.alphaIndex = 1;
            piano.rotationQuaternion = BABYLON.Quaternion.Identity();
            if (!motore) { piano.parent = s.radice; piano.position.set(0, 0.012, -0.03); }
            this._macchie.push(piano);
            return { piano, slitta: s };
        });
        if (!motore) return;
        const su = new V(0, 1, 0), giu = new V(0, -1, 0), avanti = new V(), destra = new V(), da = new V(), a = new V();
        this._seguiImpronte = sc.onBeforeRenderObservable.add(() => {
            for (const { piano, slitta } of elenco) {
                const m = slitta.radice.computeWorldMatrix(true);
                const o = slitta.radice.getAbsolutePosition();
                da.copyFrom(o).addInPlace(su.scale(0.6));
                a.copyFrom(o).addInPlace(giu.scale(20));
                const corpo = slitta.radice.parent;
                motore.raycastToRef(da, a, esito, { collideWith: 3, ignoreBody: corpo && corpo.physicsBody ? corpo.physicsBody : undefined });
                if (!esito.hasHit) { piano.isVisible = false; continue; }
                const altezza = Math.max(0, esito.hitDistance - 0.6);
                const presenza = Math.max(0, 1 - altezza / 2.5);
                piano.isVisible = presenza > 0.02;
                if (!piano.isVisible) continue;
                const n = esito.hitNormalWorld;
                V.TransformNormalToRef(new V(0, 0, 1), m, avanti);
                avanti.subtractInPlace(n.scale(V.Dot(avanti, n))).normalize();
                V.CrossToRef(n, avanti, destra);
                BABYLON.Quaternion.RotationQuaternionFromAxisToRef(destra, n, avanti, piano.rotationQuaternion);
                piano.position.copyFrom(esito.hitPointWorld).addInPlace(n.scale(0.012)).addInPlace(avanti.scale(-0.03));
                piano.visibility = presenza;
                const allarga = 1 + altezza * 0.35;
                piano.scaling.set(allarga, 1, allarga);
            }
        });
    }

    _bagliore(rapporto) {
        // glow layer ricreato con la risoluzione richiesta, solo sulle mesh luminose
        const r = this._risorse, sc = this.scena;
        const vecchio = sc.effectLayers && sc.effectLayers.find(s => s.name === 'BaglioreNoel');
        if (vecchio) vecchio.dispose();
        r.slitte.forEach(s => { s.strato = null; });
        if (!rapporto) return;
        const strato = new BABYLON.GlowLayer('BaglioreNoel', sc, { mainTextureRatio: rapporto, blurKernelSize: rapporto >= 0.5 ? 32 : 16 });
        strato.intensity = r.paesaggio && r.paesaggio.intensitaBagliore ? r.paesaggio.intensitaBagliore : 0.75;
        const luminose = [];
        if (r.pista) luminose.push(...r.pista.lucine);
        if (r.paesaggio && r.paesaggio.lucine) luminose.push(...r.paesaggio.lucine);
        r.slitte.forEach(s => { luminose.push(...[...s.fari, ...s.stop, ...s.lucine].map(l => l.mesh)); s.strato = strato; });
        luminose.forEach(m => strato.addIncludedOnlyMesh(m));
    }

    _semplifica(attiva) {
        // pbr -> standard senza speculare per le superfici opache non luminose (reversibile)
        const r = this._risorse, sc = this.scena;
        const meshes = [];
        if (r.pista) meshes.push(...r.pista.mesh.filter(m => !/^Collisione/.test(m.name)));
        r.slitte.forEach(s => meshes.push(...s.radice.getChildMeshes(false)));
        r.piloti.forEach(p => meshes.push(...p.mesh));
        this._cacheStandard = this._cacheStandard || new Map();
        for (const m of meshes) {
            if (attiva) {
                const pbr = m.material;
                if (!pbr || pbr.getClassName() !== 'PBRMaterial') continue;
                const e = pbr.emissiveColor;
                if ((e && e.r + e.g + e.b > 0.001) || pbr.transparencyMode === 2 || pbr.needAlphaBlending() || /Disco|Decalco|Sfumabile|Faro|Stop|Lucin|Luce/.test(pbr.name)) continue;
                let std = this._cacheStandard.get(pbr);
                if (!std) {
                    std = new BABYLON.StandardMaterial(pbr.name + '_Std', sc);
                    std.diffuseColor = pbr.albedoColor.toGammaSpace();
                    if (pbr.albedoTexture) std.diffuseTexture = pbr.albedoTexture;
                    std.specularColor = BABYLON.Color3.Black();
                    std.backFaceCulling = pbr.backFaceCulling;
                    std.maxSimultaneousLights = 2;
                    this._cacheStandard.set(pbr, std);
                }
                m._materialeOriginale = pbr;
                m.material = std;
            } else if (m._materialeOriginale) {
                m.material = m._materialeOriginale;
                m._materialeOriginale = null;
            }
        }
    }

    _effetti(tipo) {
        // post-processing: nessuno, solo fxaa, oppure tone mapping + nitidezza + vignettatura
        const sc = this.scena;
        if (this._pipeline) { this._pipeline.dispose(); this._pipeline = null; }
        const cam = sc.activeCamera;
        if (tipo === 'nessuno' || !cam) return;
        const p = new BABYLON.DefaultRenderingPipeline('qualitaGrafica', false, sc, [cam]);
        if (tipo === 'fxaa') {
            p.fxaaEnabled = true;
            p.imageProcessingEnabled = false;
        } else {
            p.samples = this.valori.antialias ? 4 : 1;
            p.fxaaEnabled = !this.valori.antialias;
            p.imageProcessingEnabled = true;
            p.imageProcessing.toneMappingEnabled = true;
            p.imageProcessing.toneMappingType = BABYLON.ImageProcessingConfiguration.TONEMAPPING_ACES;
            p.imageProcessing.exposure = 1.45;
            p.imageProcessing.contrast = 1.06;
            p.imageProcessing.vignetteEnabled = true;
            p.imageProcessing.vignetteWeight = 1.2;
            p.sharpenEnabled = true;
            p.sharpen.edgeAmount = 0.22;
        }
        this._pipeline = p;
    }

    cameraCambiata() {
        // da chiamare se la camera attiva viene sostituita (il post-processing e' legato alla camera)
        this.modificaMateriali(() => this._effetti(this.valori.effetti));
        if (this.scena.activeCamera) this.scena.activeCamera.maxZ = this.valori.distanzaVisiva * 1.2;
    }

    statistiche() {
        // valori per il pannello di diagnostica
        const m = this.motore;
        return {
            fps: Math.round(m.getFps()),
            drawCall: this._strumenti ? this._strumenti.drawCallsCounter.current : 0,
            triangoli: Math.round(this.scena.getActiveIndices() / 3),
            risoluzione: m.getRenderWidth() + 'x' + m.getRenderHeight(),
            scala: Math.round(this.scalaDinamica * 100),
            livello: this.livello,
            motore: this.motoreAttivo
        };
    }

    distruggi() {
        // rimozione di osservatori e risorse create
        if (this._raf) cancelAnimationFrame(this._raf);
        if (this.scena) {
            this.scena.onAfterRenderObservable.remove(this._osservatoreFps);
            this.scena.onNewMeshAddedObservable.remove(this._nuovaMesh);
        }
        if (this._generatore) this._generatore.dispose();
        if (this.scena && this._seguiImpronte) this.scena.onBeforeRenderObservable.remove(this._seguiImpronte);
        (this._macchie || []).forEach(m => { if (m.material) m.material.dispose(); m.dispose(); });
        if (this._pipeline) this._pipeline.dispose();
        if (this._strumenti) this._strumenti.dispose();
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = QualitaGrafica;
if (typeof window !== 'undefined') window.QualitaGrafica = QualitaGrafica;
