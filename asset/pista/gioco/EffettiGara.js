/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * EffettiGara.js v1.2 - realismo in gara: neve dai pattini, nuvola dell'elica, solchi sulla neve, atterraggi, respiro del pilota, abbagliamento in galleria
 * punti di emissione impostabili per vettura (profiloEffetti), smaltimento completo alla sostituzione
 */

class EffettiGara {

    constructor(scena, guida, slitta, opzioni = {}) {
        // sistemi di particelle condivisi, solchi a nastro, osservatore per frame
        this.scena = scena;
        this.guida = guida;
        this.slitta = slitta;
        this.o = Object.assign({
            camere: null, livello: 2, scalaParticelle: 1, puntiSolco: 260, passoSolco: 0.38,
            pattini: [[-0.47, 0.02, -0.55], [0.47, 0.02, -0.55]], coda: [0, 0.35, -1.9], muso: [0, 1.36, 0.44],
            larghezzaSolco: 0.12, respiro: true, galleria: true
        }, opzioni);
        this._esito = new BABYLON.PhysicsRaycastResult();
        this._velocita = BABYLON.Vector3.Zero();
        this._posPrima = null;
        this._inAria = 0;
        this._vyAria = 0;
        this._aTerra = true;
        this._tempoRespiro = 0;
        this._adattamento = 1;
        this._ultimaEsposizione = null;
        this._tex = EffettiGara._sbuffo(scena);
        this._preparaSpruzzi();
        this._preparaNuvola();
        this._preparaAtterraggio();
        this._preparaRespiro();
        this._preparaSolchi();
        const ip = scena.imageProcessingConfiguration;
        if (ip && ip.exposure === 1) ip.exposure = 0.9999;
        this.applicaQualita({ effettiGara: this.o.livello, particelle: this.o.scalaParticelle });
        this._osservatore = scena.onBeforeRenderObservable.add(() => this._aggiorna());
    }

    static _sbuffo(scena) {
        // sbuffo morbido condiviso
        const t0 = EffettiGara._texSbuffo;
        if (t0 && t0.getScene() === scena && scena.textures.indexOf(t0) >= 0) return t0;
        const t = new BABYLON.DynamicTexture('SbuffoNeve', 64, scena, false);
        const c = t.getContext(), g = c.createRadialGradient(32, 32, 1, 32, 32, 32);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g; c.fillRect(0, 0, 64, 64); t.hasAlpha = true; t.update();
        EffettiGara._texSbuffo = t;
        return t;
    }

    get particelle() {
        // sistemi da passare al replay per la moviola
        return [this.spruzzi, this.nuvola, this.botta, this.respiro].filter(Boolean);
    }

    _sistema(nome, capacita) {
        // impostazioni comuni
        const ps = new BABYLON.ParticleSystem(nome, capacita, this.scena);
        ps.particleTexture = this._tex;
        ps.emitter = BABYLON.Vector3.Zero();
        ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
        ps.isLocal = false;
        return ps;
    }

    _preparaSpruzzi() {
        // polvere di neve sollevata dai pattini: nasce dietro i pattini, verso l'esterno e all'indietro
        const ps = this._sistema('NevePattini', 900);
        ps.minLifeTime = 0.35; ps.maxLifeTime = 0.85;
        ps.addSizeGradient(0, 0.1, 0.18); ps.addSizeGradient(1, 0.4, 0.75);
        ps.addColorGradient(0, new BABYLON.Color4(1, 1, 1, 0.85));
        ps.addColorGradient(1, new BABYLON.Color4(0.92, 0.95, 1, 0));
        ps.gravity = new BABYLON.Vector3(0, -7, 0);
        ps.minEmitPower = 1; ps.maxEmitPower = 1;
        this._dirSpruzzo = [BABYLON.Vector3.Zero(), BABYLON.Vector3.Zero()];
        this._puntiPattino = [BABYLON.Vector3.Zero(), BABYLON.Vector3.Zero()];
        ps.startPositionFunction = (m, pos, part) => {
            const k = Math.random() < 0.5 ? 0 : 1;
            part._lato = k;
            const p = this._puntiPattino[k];
            pos.set(p.x + (Math.random() - 0.5) * 0.12, p.y, p.z + (Math.random() - 0.5) * 0.12);
        };
        ps.startDirectionFunction = (m, dir, part) => {
            const d = this._dirSpruzzo[part._lato || 0];
            dir.set(d.x * (0.7 + Math.random() * 0.6) + (Math.random() - 0.5) * 0.8, d.y * (0.6 + Math.random() * 0.8), d.z * (0.7 + Math.random() * 0.6) + (Math.random() - 0.5) * 0.8);
        };
        ps.emitRate = 0;
        ps.start();
        this.spruzzi = ps;
    }

    _preparaNuvola() {
        // nube di neve fine soffiata dall'elica, a filo del terreno dietro la slitta
        const ps = this._sistema('NuvolaElica', 420);
        ps.minLifeTime = 0.9; ps.maxLifeTime = 1.9;
        ps.addSizeGradient(0, 0.5, 0.9); ps.addSizeGradient(1, 2.6, 3.8);
        ps.addColorGradient(0, new BABYLON.Color4(1, 1, 1, 0));
        ps.addColorGradient(0.12, new BABYLON.Color4(0.97, 0.98, 1, 0.5));
        ps.addColorGradient(1, new BABYLON.Color4(0.9, 0.93, 1, 0));
        ps.minAngularSpeed = -1; ps.maxAngularSpeed = 1;
        ps.gravity = new BABYLON.Vector3(0, -0.6, 0);
        ps.minEmitPower = 1; ps.maxEmitPower = 1;
        this._puntoCoda = BABYLON.Vector3.Zero();
        this._dirCoda = BABYLON.Vector3.Zero();
        ps.startPositionFunction = (m, pos) => {
            const p = this._puntoCoda;
            pos.set(p.x + (Math.random() - 0.5) * 1.2, p.y + Math.random() * 0.3, p.z + (Math.random() - 0.5) * 1.2);
        };
        ps.startDirectionFunction = (m, dir) => {
            const d = this._dirCoda;
            dir.set(d.x + (Math.random() - 0.5) * 2.2, d.y + Math.random() * 0.9, d.z + (Math.random() - 0.5) * 2.2);
        };
        ps.emitRate = 0;
        ps.start();
        this.nuvola = ps;
    }

    _preparaAtterraggio() {
        // sbuffo a corona quando la slitta tocca terra dopo un salto
        const ps = this._sistema('AtterraggioNeve', 360);
        ps.minLifeTime = 0.5; ps.maxLifeTime = 1.3;
        ps.addSizeGradient(0, 0.2, 0.5); ps.addSizeGradient(1, 1.2, 2.2);
        ps.addColorGradient(0, new BABYLON.Color4(1, 1, 1, 0.8));
        ps.addColorGradient(1, new BABYLON.Color4(0.92, 0.95, 1, 0));
        ps.gravity = new BABYLON.Vector3(0, -4.5, 0);
        ps.minEmitPower = 1; ps.maxEmitPower = 1;
        this._centroBotta = BABYLON.Vector3.Zero();
        this._forzaBotta = 3;
        ps.startPositionFunction = (m, pos) => {
            const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 0.8;
            pos.set(this._centroBotta.x + Math.cos(a) * r, this._centroBotta.y + 0.05, this._centroBotta.z + Math.sin(a) * r * 1.4);
        };
        ps.startDirectionFunction = (m, dir) => {
            const a = Math.random() * Math.PI * 2, f = this._forzaBotta;
            dir.set(Math.cos(a) * f * (0.5 + Math.random()), f * (0.4 + Math.random() * 0.8), Math.sin(a) * f * (0.5 + Math.random()));
        };
        ps.emitRate = 0; ps.manualEmitCount = 0;
        ps.start();
        this.botta = ps;
    }

    _preparaRespiro() {
        // nuvoletta di condensa dal muso del pilota, a intervalli
        const ps = this._sistema('RespiroPilota', 40);
        ps.minLifeTime = 0.8; ps.maxLifeTime = 1.4;
        ps.addSizeGradient(0, 0.05, 0.08); ps.addSizeGradient(1, 0.35, 0.5);
        ps.addColorGradient(0, new BABYLON.Color4(1, 1, 1, 0.4));
        ps.addColorGradient(1, new BABYLON.Color4(1, 1, 1, 0));
        ps.gravity = new BABYLON.Vector3(0, 0.25, 0);
        ps.minEmitPower = 1; ps.maxEmitPower = 1;
        this._puntoMuso = BABYLON.Vector3.Zero(); this._dirMuso = BABYLON.Vector3.Zero();
        ps.startPositionFunction = (m, pos) => { pos.copyFrom(this._puntoMuso); };
        ps.startDirectionFunction = (m, dir) => {
            dir.set(this._dirMuso.x + (Math.random() - 0.5) * 0.15, this._dirMuso.y + (Math.random() - 0.5) * 0.1, this._dirMuso.z + (Math.random() - 0.5) * 0.15);
        };
        ps.emitRate = 0; ps.manualEmitCount = 0;
        ps.start();
        this.respiro = ps;
    }

    _preparaSolchi() {
        // due nastri sottili (uno per pattino) che scuriscono la neve per moltiplicazione e sfumano con la distanza
        const sc = this.scena, N = this.o.puntiSolco;
        this._solchi = [0, 1].map(() => ({ p: new Float32Array(N * 3), rotto: new Uint8Array(N), n: 0, ultimo: null }));
        const pos = new Float32Array(N * 2 * 2 * 3), col = new Float32Array(N * 2 * 2 * 4), ind = [];
        for (let s = 0; s < 2; s++) {
            const b = s * N * 2;
            for (let i = 0; i < N - 1; i++) {
                const a0 = b + i * 2, a1 = a0 + 1, b0 = a0 + 2, b1 = a0 + 3;
                ind.push(a0, b0, a1, a1, b0, b1);
            }
        }
        const m = new BABYLON.Mesh('SolchiPattini', sc);
        const vd = new BABYLON.VertexData();
        vd.positions = pos; vd.colors = col; vd.indices = ind;
        vd.normals = new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0));
        vd.applyToMesh(m, true);
        m.hasVertexAlpha = false;
        m.isPickable = false;
        m.alwaysSelectAsActiveMesh = true;
        const mat = new BABYLON.StandardMaterial('SolchiPattini', sc);
        mat.diffuseColor = BABYLON.Color3.Black();
        mat.specularColor = BABYLON.Color3.Black();
        mat.emissiveColor = BABYLON.Color3.White();
        mat.disableLighting = true;
        mat.alpha = 0.999;
        mat.alphaMode = BABYLON.Engine.ALPHA_MULTIPLY;
        mat.backFaceCulling = false;
        mat.zOffset = -2;
        mat.useVertexColors = true;
        m.material = mat;
        this.solchi = m;
        this._posSolchi = pos; this._colSolchi = col;
    }

    applicaQualita(v) {
        // livello 0: solo neve dai pattini; 1: + nuvola, solchi, atterraggi, galleria; 2: + respiro e vibrazione
        if (v.effettiGara !== undefined) this.livello = v.effettiGara;
        if (v.particelle !== undefined) this.scalaParticelle = v.particelle;
        this.solchi.setEnabled(this.livello >= 1);
        if (this.livello < 1) this.nuvola.emitRate = 0;
        if (this.scalaParticelle <= 0) this.particelle.forEach(p => { p.emitRate = 0; });
    }

    _aggiorna() {
        // stato della slitta ricavato dal moto della radice: vale anche durante il replay
        const sc = this.scena, V = BABYLON.Vector3;
        const dtReale = Math.min(0.1, sc.getEngine().getDeltaTime() / 1000);
        if (dtReale <= 0) return;
        const r = this.slitta.radice;
        const M = r.computeWorldMatrix(true);
        const pos = r.getAbsolutePosition();
        if (this._posPrima) {
            const salto = V.Distance(pos, this._posPrima);
            if (salto > 6) { this._interrompiSolchi(); this._velocita.setAll(0); }
            else this._velocita = V.Lerp(this._velocita, pos.subtract(this._posPrima).scale(1 / dtReale), 0.3);
        }
        this._posPrima = pos.clone();
        const avanti = V.TransformNormal(new V(0, 0, 1), M).normalize();
        const destra = V.TransformNormal(new V(1, 0, 0), M).normalize();
        const su = V.TransformNormal(new V(0, 1, 0), M).normalize();
        const v = this._velocita.length();
        const vAvanti = V.Dot(this._velocita, avanti), vLato = V.Dot(this._velocita, destra);
        const pe = sc.getPhysicsEngine();
        let distanzaTerra = 0;
        if (pe) {
            const da = pos.add(su.scale(0.5));
            pe.raycastToRef(da, da.subtract(new V(0, 6, 0)), this._esito, { collideWith: 3, ignoreBody: this.guida && this.guida.fisico });
            distanzaTerra = this._esito.hasHit ? Math.max(0, this._esito.hitDistance - 0.5) : 99;
        }
        const aTerra = distanzaTerra < 0.22;
        const scala = this.scalaParticelle;
        for (let k = 0; k < 2; k++) {
            V.TransformCoordinatesToRef(V.FromArray(this.o.pattini[k]), M, this._puntiPattino[k]);
            const esterno = k === 0 ? -1 : 1;
            const d = this._dirSpruzzo[k];
            const deriva = Math.min(1.5, Math.abs(vLato) / 6) * (Math.sign(vLato) === esterno ? 1.6 : 0.4);
            d.copyFrom(this._velocita.scale(0.42)).addInPlace(destra.scale(esterno * (1.2 + Math.min(2, v * 0.04) + deriva * 3))).addInPlace(new V(0, 1.6 + Math.min(3, v * 0.06) + deriva, 0));
        }
        this.spruzzi.emitRate = aTerra && scala > 0 ? Math.min(600, (v * 9 + Math.abs(vLato) * 30) * scala) * (v > 1.5 ? 1 : 0) : 0;
        const giri = this.slitta.giri || 0;
        if (this.livello >= 1 && scala > 0) {
            V.TransformCoordinatesToRef(V.FromArray(this.o.coda), M, this._puntoCoda);
            this._puntoCoda.y -= Math.min(distanzaTerra, 3);
            this._dirCoda.copyFrom(avanti.scale(-(2 + giri * 7))).addInPlace(new V(0, 0.8, 0)).addInPlace(this._velocita.scale(0.62));
            const vicino = Math.max(0, 1 - distanzaTerra / 2.5);
            this.nuvola.emitRate = Math.min(260, (giri * giri * 150 + v * 2.2) * vicino * scala);
        }
        if (!aTerra) {
            this._inAria += dtReale;
            this._vyAria = Math.min(this._vyAria, this._velocita.y);
        } else if (!this._aTerra) {
            const forza = Math.min(1, Math.max(0, (-this._vyAria - 2) / 9) + Math.min(0.5, this._inAria * 0.3));
            if (this._inAria > 0.2 && forza > 0.05) {
                if (this.livello >= 1 && scala > 0) {
                    this._centroBotta.copyFrom(pos);
                    this._forzaBotta = 2 + forza * 4;
                    this.botta.manualEmitCount = Math.round((40 + forza * 160) * Math.min(1.4, scala));
                }
                if (this.o.camere && this.o.camere.scossa) this.o.camere.scossa(0.35 + forza * 0.9);
            }
            this._inAria = 0; this._vyAria = 0;
        } else {
            this._inAria = 0; this._vyAria = 0;
        }
        this._aTerra = aTerra;
        if (this.o.camere && this.o.camere.vibrazione) {
            this.o.camere.vibrazione(this.livello >= 2 && aTerra ? Math.pow(Math.min(1, v / 46), 2) : 0);
        }
        if (this.livello >= 1) this._aggiornaSolchi(aTerra, M);
        if (this.livello >= 2 && this.o.respiro && scala > 0) {
            this._tempoRespiro -= dtReale * (sc.scalaTempo === undefined ? 1 : sc.scalaTempo);
            if (this._tempoRespiro <= 0) {
                this._tempoRespiro = 1.6 + Math.random() * 1.2;
                V.TransformCoordinatesToRef(V.FromArray(this.o.muso), M, this._puntoMuso);
                this._dirMuso.copyFrom(avanti.scale(0.5)).addInPlace(this._velocita.scale(0.85));
                this.respiro.manualEmitCount = 7;
            }
        }
        if (this.o.galleria && this.livello >= 1) this._abbagliamento(dtReale);
    }

    _interrompiSolchi() {
        // salto di posizione (rientro, replay): i solchi riprendono da capo
        this._solchi.forEach(s => { s.ultimo = null; });
    }

    _aggiornaSolchi(aTerra, M) {
        // nuovo punto ogni passoSolco metri; in volo il nastro si spezza
        const V = BABYLON.Vector3, N = this.o.puntiSolco;
        let cambiato = false;
        for (let k = 0; k < 2; k++) {
            const s = this._solchi[k];
            const q = this._puntiPattino[k];
            if (!aTerra) {
                if (s.ultimo) { s.ultimo = null; this._spingi(s, q, 1); cambiato = true; }
                continue;
            }
            if (!s.ultimo) { this._spingi(s, q, 1); s.ultimo = q.clone(); cambiato = true; continue; }
            if (V.DistanceSquared(q, s.ultimo) >= this.o.passoSolco * this.o.passoSolco) {
                this._spingi(s, q, 0); s.ultimo.copyFrom(q); cambiato = true;
            }
        }
        if (!cambiato) return;
        const P = this._posSolchi, C = this._colSolchi, w = this.o.larghezzaSolco / 2;
        for (let k = 0; k < 2; k++) {
            const s = this._solchi[k], base = k * N * 2;
            for (let i = 0; i < N; i++) {
                const j = Math.min(s.n - 1, i + 1), h = Math.max(0, i - 1);
                let dx = 0, dz = 0;
                if (s.n > 1) {
                    dx = s.p[h * 3] - s.p[j * 3]; dz = s.p[h * 3 + 2] - s.p[j * 3 + 2];
                }
                const l = Math.hypot(dx, dz) || 1;
                const nx = -dz / l * w, nz = dx / l * w;
                const q = Math.min(i, Math.max(0, s.n - 1));
                const x = s.p[q * 3], y = s.p[q * 3 + 1] + 0.012, z = s.p[q * 3 + 2];
                const a = (base + i * 2) * 3;
                P[a] = x + nx; P[a + 1] = y; P[a + 2] = z + nz;
                P[a + 3] = x - nx; P[a + 4] = y; P[a + 5] = z - nz;
                const vivo = i < s.n && !s.rotto[i];
                const alfa = vivo ? Math.pow(1 - i / N, 0.7) * Math.min(1, i / 2 + 0.3) : 0;
                const c = (base + i * 2) * 4;
                const r = 1 - 0.26 * alfa, g = 1 - 0.22 * alfa, bl = 1 - 0.12 * alfa;
                C[c] = r; C[c + 1] = g; C[c + 2] = bl; C[c + 3] = 1;
                C[c + 4] = r; C[c + 5] = g; C[c + 6] = bl; C[c + 7] = 1;
            }
        }
        this.solchi.updateVerticesData(BABYLON.VertexBuffer.PositionKind, P, false, false);
        this.solchi.updateVerticesData(BABYLON.VertexBuffer.ColorKind, C, false, false);
    }

    _spingi(s, q, rotto) {
        // inserisce in testa e fa scorrere gli altri punti
        const N = this.o.puntiSolco;
        s.p.copyWithin(3, 0, (N - 1) * 3);
        s.rotto.copyWithin(1, 0, N - 1);
        s.p[0] = q.x; s.p[1] = q.y; s.p[2] = q.z;
        s.rotto[0] = rotto;
        s.n = Math.min(N, s.n + 1);
    }

    _abbagliamento(dt) {
        // occhio che si adatta: buio sotto il ponte, abbagliato all'uscita
        const sc = this.scena, cam = sc.activeCamera, ip = sc.imageProcessingConfiguration, pe = sc.getPhysicsEngine();
        if (!cam || !ip || !pe) return;
        if (this._ultimaEsposizione !== null && Math.abs(ip.exposure - this._ultimaEsposizione) > 1e-4) {
            this._esposizioneBase = ip.exposure / (this._kEsposizione || 1);
        }
        if (this._esposizioneBase === undefined) this._esposizioneBase = ip.exposure;
        const p = cam.globalPosition || cam.position;
        pe.raycastToRef(p, p.add(new BABYLON.Vector3(0, 9, 0)), this._esito, { collideWith: 1 });
        const coperto = this._esito.hasHit;
        if (coperto) this._eraCoperto = true;
        let obiettivo = coperto ? 0.62 : 1;
        if (!coperto && this._eraCoperto) { this._adattamento = Math.max(this._adattamento, 1.38); this._eraCoperto = false; }
        const tau = obiettivo < this._adattamento ? 0.22 : 0.9;
        this._adattamento += (obiettivo - this._adattamento) * (1 - Math.exp(-dt / tau));
        const k = Math.abs(this._adattamento - 1) < 0.002 ? 1 : this._adattamento;
        this._kEsposizione = k;
        let e = this._esposizioneBase * k;
        if (Math.abs(e - 1) < 1e-4) e = 0.9999;
        ip.exposure = e;
        this._ultimaEsposizione = e;
    }

    distruggi() {
        // rimozione
        this.scena.onBeforeRenderObservable.remove(this._osservatore);
        // la texture condivisa resta in scena: la usano gli effetti dell'altra vettura e quelli che verranno
        this.particelle.forEach(p => p.dispose(p.particleTexture !== EffettiGara._texSbuffo));
        if (this.solchi.material) this.solchi.material.dispose();
        this.solchi.dispose();
    }
}

if (typeof window !== 'undefined') window.EffettiGara = EffettiGara;
