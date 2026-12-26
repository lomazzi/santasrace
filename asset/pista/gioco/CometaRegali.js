/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * CometaRegali.js v1.1 - cometa che attraversa il cielo durante la gara e lancia pacchi regalo col paracadute davanti ai concorrenti;
 * ogni pacco e' una sorpresa: secondi tolti o aggiunti al tempo totale, turbo fino a 300 km/h, guasto al motore.
 * Tutto si disegna da un registro di eventi con l'orario del replay, cosi' la moviola rivede cometa, pacchi ed effetti.
 * In rete: chi ospita genera comete e pacchi, l'altro li riceve; le prese passano dall'arbitro del server
 */

class CometaRegali {

    static get COLORI() {
        // carta dei pacchi e colore del nastro
        return [
            [[0.86, 0.10, 0.12], [1.00, 0.82, 0.30]],
            [[0.10, 0.55, 0.22], [1.00, 0.86, 0.36]],
            [[0.12, 0.34, 0.86], [0.96, 0.96, 1.00]],
            [[0.98, 0.72, 0.12], [0.80, 0.08, 0.10]],
            [[0.56, 0.18, 0.78], [0.98, 0.86, 0.40]],
            [[0.92, 0.94, 0.98], [0.85, 0.10, 0.14]]
        ];
    }

    constructor(scena, pista, opzioni = {}) {
        // concorrenti: [{ chiave, nome, guida, concorrente, auto, giocatore }]
        this.scena = scena;
        this.pista = pista;
        this.o = Object.assign({
            concorrenti: [], orologio: () => 0, tempoReplay: () => 0, inReplay: () => false, contesto: () => null,
            intervallo: [25, 40], primaCometa: [16, 24], durataCometa: 3.4, pacchiPerCometa: [5, 8], pacchiMassimi: 12, durataPacco: 22,
            probabilita: { meno: 0.4, piu: 0.2, turbo: 0.2, guasto: 0.2 }, velocitaTurbo: 300 / 3.6, durataTurbo: 5, guastoMassimo: 3,
            attrazione: 0.6, volume: 0.55, etichette: true, ridotta: false, alRegalo: null, generatore: true, alLancio: null, arbitro: null
        }, opzioni);
        this.attivo = true;
        this.comete = [];
        this.pacchi = [];
        this.effetti = [];
        this.bonus = {};
        this.o.concorrenti.forEach(c => { this.bonus[c.chiave] = 0; });
        this._prossima = this.o.orologio() + this._caso(this.o.primaCometa);
        this._tPrima = null;
        this._fov = 0;
        this._suoniVivi = [];
        this._costruisci();
        this._osservatore = scena.onBeforeRenderObservable.add(() => this._aggiorna());
    }

    _caso(intervallo) {
        // valore uniforme in [a, b]
        return intervallo[0] + Math.random() * (intervallo[1] - intervallo[0]);
    }

    _texture(nome, lato, disegna) {
        // texture dinamica disegnata una volta
        const t = new BABYLON.DynamicTexture(nome, { width: lato, height: lato }, this.scena, true);
        const c = t.getContext();
        disegna(c, lato);
        t.hasAlpha = true;
        t.update();
        return t;
    }

    _materiale(nome, texture, colore, additivo = true) {
        // materiale autoilluminato per luci, aloni e scie
        const m = new BABYLON.StandardMaterial(nome, this.scena);
        m.disableLighting = true;
        m.diffuseColor = BABYLON.Color3.Black();
        m.emissiveColor = colore || BABYLON.Color3.White();
        m.specularColor = BABYLON.Color3.Black();
        if (texture) { m.emissiveTexture = texture; m.opacityTexture = texture; }
        m.alphaMode = additivo ? BABYLON.Engine.ALPHA_ADD : BABYLON.Engine.ALPHA_COMBINE;
        m.backFaceCulling = false;
        m.fogEnabled = false;
        m.disableDepthWrite = true;
        this._materiali.push(m);
        return m;
    }

    _costruisci() {
        // modelli, materiali, particelle e strati della pagina
        const sc = this.scena, V = BABYLON.Vector3, C3 = BABYLON.Color3, MB = BABYLON.MeshBuilder;
        this._materiali = [];
        this._mesh = [];
        this.particelle = [];
        this.texPunto = this._texture('PuntoCometa', 64, (c, l) => {
            const g = c.createRadialGradient(l / 2, l / 2, 0, l / 2, l / 2, l / 2);
            g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.75)'); g.addColorStop(0.6, 'rgba(255,255,255,.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
            c.fillStyle = g; c.fillRect(0, 0, l, l);
        });
        this.texScia = this._texture('ScieCometa', 64, (c, l) => {
            const g = c.createLinearGradient(0, 0, 0, l);
            g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
            c.fillStyle = g; c.fillRect(0, 0, l, l);
        });
        this.texRaggio = this._texture('RaggioPacco', 64, (c, l) => {
            const g = c.createLinearGradient(0, l, 0, 0);
            g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.35, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
            c.fillStyle = g; c.fillRect(0, 0, l, l);
            const o = c.getImageData(0, 0, l, l);
            for (let y = 0; y < l; y++) for (let x = 0; x < l; x++) {
                const k = 1 - Math.pow(Math.abs(x - l / 2) / (l / 2), 1.6);
                o.data[(y * l + x) * 4 + 3] *= Math.max(0, k);
            }
            c.putImageData(o, 0, 0);
        });

        this.testa = MB.CreateSphere('TestaCometa', { diameter: 5.5, segments: 10 }, sc);
        this.testa.material = this._materiale('MatTestaCometa', null, new C3(1, 1, 1), false);
        this.testa.material.disableDepthWrite = false;
        this.alone = MB.CreatePlane('AloneCometa', { size: 1 }, sc);
        this.alone.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
        this.alone.material = this._materiale('MatAloneCometa', this.texPunto, new C3(0.85, 0.92, 1));
        this.aloneLargo = MB.CreatePlane('AloneLargoCometa', { size: 1 }, sc);
        this.aloneLargo.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
        this.aloneLargo.material = this._materiale('MatAloneLargoCometa', this.texPunto, new C3(0.35, 0.5, 0.9));
        this.lucePrato = MB.CreateDisc('LuceCometaNeve', { radius: 1, tessellation: 32 }, sc);
        this.lucePrato.rotation.x = Math.PI / 2;
        this.lucePrato.material = this._materiale('MatLuceCometaNeve', this.texPunto, new C3(0.22, 0.3, 0.6));
        this.lucePrato.material.zOffset = -2;
        this.scieCometa = [
            this._striscia('ScieLargaCometa', 46, new C3(0.45, 0.62, 1)),
            this._striscia('ScieNucleoCometa', 46, new C3(1, 0.95, 0.82))
        ];
        [this.testa, this.alone, this.aloneLargo, this.lucePrato].forEach(m => { m.isPickable = false; m.isVisible = false; this._mesh.push(m); });
        [this.testa, this.alone, this.aloneLargo, ...this.scieCometa.map(x => x.mesh)].forEach(m => { m.renderingGroupId = 1; });
        const bagliore = sc.effectLayers && sc.effectLayers.find(s => s.name === 'BaglioreNoel');
        if (bagliore && bagliore.addIncludedOnlyMesh) bagliore.addIncludedOnlyMesh(this.testa);

        const ridotta = this.o.ridotta ? 0.5 : 1;
        this.scintille = this._particelle('ScintilleCometa', Math.round(700 * ridotta), this.texPunto, true);
        Object.assign(this.scintille, { minLifeTime: 0.5, maxLifeTime: 1.4, minSize: 1.2, maxSize: 3.5, minEmitPower: 2, maxEmitPower: 9, emitRate: 0 });
        this.scintille.color1 = new BABYLON.Color4(1, 0.95, 0.8, 1); this.scintille.color2 = new BABYLON.Color4(0.6, 0.8, 1, 1); this.scintille.colorDead = new BABYLON.Color4(0.3, 0.4, 1, 0);
        this.scintille.gravity = new V(0, -9, 0);
        this.scintille.createSphereEmitter(1.2);
        this.scintille.emitter = new V(0, -999, 0);
        this.scintille.renderingGroupId = 1;
        this.coriandoli = [[new BABYLON.Color4(1, 0.2, 0.2, 1), new BABYLON.Color4(1, 0.85, 0.2, 1)], [new BABYLON.Color4(0.2, 0.9, 0.4, 1), new BABYLON.Color4(0.3, 0.6, 1, 1)]].map((col, k) => {
            const p = this._particelle('CoriandoliPacco' + k, Math.round(240 * ridotta), this.texPunto, false);
            Object.assign(p, { minLifeTime: 0.6, maxLifeTime: 1.3, minSize: 0.12, maxSize: 0.32, minEmitPower: 4, maxEmitPower: 10, emitRate: 0, manualEmitCount: 0 });
            p.color1 = col[0]; p.color2 = col[1]; p.colorDead = new BABYLON.Color4(col[1].r, col[1].g, col[1].b, 0);
            p.gravity = new V(0, -12, 0);
            p.createSphereEmitter(0.6);
            p.emitter = new V(0, -999, 0);
            return p;
        });

        this.modelliPacco = CometaRegali.COLORI.map((col, k) => this._modelloPacco('Pacco_' + k, col[0], col[1]));
        this.modelloParacadute = this._modelloParacadute();
        this.modelloRaggio = MB.CreatePlane('RaggioPacco', { width: 1.8, height: 16 }, sc);
        this.modelloRaggio.bakeTransformIntoVertices(BABYLON.Matrix.Translation(0, 8, 0));
        this.modelloRaggio.billboardMode = BABYLON.Mesh.BILLBOARDMODE_Y;
        this.modelloRaggio.material = this._materiale('MatRaggioPacco', this.texRaggio, new C3(1, 0.78, 0.35));
        [...this.modelliPacco, this.modelloParacadute, this.modelloRaggio].forEach(m => { m.isVisible = false; m.isPickable = false; this._mesh.push(m); });

        this.perConcorrente = {};
        this.o.concorrenti.forEach(c => {
            const turbo = this._particelle('ScieTurbo_' + c.chiave, Math.round(360 * ridotta), this.texPunto, true);
            Object.assign(turbo, { minLifeTime: 0.18, maxLifeTime: 0.45, minSize: 0.25, maxSize: 0.7, minEmitPower: 6, maxEmitPower: 14, emitRate: 0 });
            turbo.color1 = new BABYLON.Color4(0.7, 0.95, 1, 1); turbo.color2 = new BABYLON.Color4(1, 0.85, 0.4, 1); turbo.colorDead = new BABYLON.Color4(0.2, 0.4, 1, 0);
            turbo.emitter = c.guida.corpo;
            turbo.minEmitBox = new V(-0.4, -0.2, -1.5); turbo.maxEmitBox = new V(0.4, 0.3, -1.3);
            turbo.direction1 = new V(-0.2, 0.1, -1); turbo.direction2 = new V(0.2, 0.4, -1);
            const fumo = this._particelle('FumoGuasto_' + c.chiave, Math.round(160 * ridotta), this.texPunto, false);
            Object.assign(fumo, { minLifeTime: 0.9, maxLifeTime: 1.8, minSize: 0.7, maxSize: 1.9, minEmitPower: 1, maxEmitPower: 3, emitRate: 0 });
            fumo.color1 = new BABYLON.Color4(0.16, 0.16, 0.18, 0.85); fumo.color2 = new BABYLON.Color4(0.35, 0.35, 0.38, 0.7); fumo.colorDead = new BABYLON.Color4(0.5, 0.5, 0.52, 0);
            fumo.emitter = c.guida.corpo;
            fumo.minEmitBox = new V(-0.3, 0.3, -1.0); fumo.maxEmitBox = new V(0.3, 0.6, 0.6);
            fumo.direction1 = new V(-0.3, 1, -0.6); fumo.direction2 = new V(0.3, 1.6, -1);
            fumo.gravity = new V(0, 1.2, 0);
            fumo.minAngularSpeed = -1; fumo.maxAngularSpeed = 1;
            this.perConcorrente[c.chiave] = { turbo, fumo };
        });

        this.strato = document.createElement('div');
        this.strato.className = 'cometa-strato';
        this.strato.setAttribute('aria-hidden', 'true');
        this.strato.innerHTML = '<div class="lampo-cometa"></div><div class="linee-turbo"></div>';
        document.body.appendChild(this.strato);
        this.lampo = this.strato.querySelector('.lampo-cometa');
    }

    _particelle(nome, capacita, texture, additivo) {
        // sistema di particelle con texture condivisa
        const p = new BABYLON.ParticleSystem(nome, capacita, this.scena);
        p.particleTexture = texture;
        p.blendMode = additivo ? BABYLON.ParticleSystem.BLENDMODE_ADD : BABYLON.ParticleSystem.BLENDMODE_STANDARD;
        p.isLocal = false;
        p.start();
        this.particelle.push(p);
        return p;
    }

    _striscia(nome, campioni, colore) {
        // nastro rivolto alla camera che segue la traiettoria analitica della cometa
        const sc = this.scena, n = campioni + 1;
        const m = new BABYLON.Mesh(nome, sc);
        const pos = new Float32Array(n * 2 * 3), col = new Float32Array(n * 2 * 4), uv = new Float32Array(n * 2 * 2), ind = [];
        for (let k = 0; k < n; k++) {
            uv[k * 4] = k / campioni; uv[k * 4 + 1] = 0; uv[k * 4 + 2] = k / campioni; uv[k * 4 + 3] = 1;
            if (k < campioni) { const a = k * 2; ind.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        }
        const vd = new BABYLON.VertexData();
        vd.positions = pos; vd.colors = col; vd.uvs = uv; vd.indices = ind;
        vd.applyToMesh(m, true);
        m.material = this._materiale('Mat' + nome, this.texScia, colore);
        m.hasVertexAlpha = true;
        m.material.useVertexColors = true;
        m.isPickable = false;
        m.isVisible = false;
        m.alwaysSelectAsActiveMesh = true;
        this._mesh.push(m);
        return { mesh: m, n, pos, col };
    }

    _colora(mesh, colore) {
        // colore per vertice
        const n = mesh.getTotalVertices(), c = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) { c[i * 4] = colore[0]; c[i * 4 + 1] = colore[1]; c[i * 4 + 2] = colore[2]; c[i * 4 + 3] = 1; }
        mesh.setVerticesData(BABYLON.VertexBuffer.ColorKind, c);
        return mesh;
    }

    _modelloPacco(nome, carta, nastro) {
        // scatola con nastri incrociati e fiocco, colori per vertice, un solo materiale
        const sc = this.scena, MB = BABYLON.MeshBuilder;
        const pezzi = [
            this._colora(MB.CreateBox('a', { size: 1 }, sc), carta),
            this._colora(MB.CreateBox('b', { width: 1.03, height: 1.03, depth: 0.18 }, sc), nastro),
            this._colora(MB.CreateBox('c', { width: 0.18, height: 1.03, depth: 1.03 }, sc), nastro)
        ];
        [-1, 1].forEach(l => {
            const t = this._colora(MB.CreateTorus('d', { diameter: 0.34, thickness: 0.09, tessellation: 12 }, sc), nastro);
            t.position.set(l * 0.15, 0.6, 0); t.rotation.set(0, 0, l * 0.9 + Math.PI / 2);
            pezzi.push(t);
        });
        const nodo = this._colora(MB.CreateSphere('e', { diameter: 0.16, segments: 6 }, sc), nastro);
        nodo.position.y = 0.55;
        pezzi.push(nodo);
        const m = BABYLON.Mesh.MergeMeshes(pezzi, true, true);
        m.name = nome;
        const mat = new BABYLON.StandardMaterial('Mat' + nome, sc);
        mat.diffuseColor = new BABYLON.Color3(1, 1, 1);
        mat.specularColor = new BABYLON.Color3(0.35, 0.35, 0.35);
        mat.emissiveColor = new BABYLON.Color3(0.2, 0.2, 0.2);
        m.material = mat;
        this._materiali.push(mat);
        return m;
    }

    _modelloParacadute() {
        // calotta a spicchi bianchi e rossi con quattro cordini
        const sc = this.scena, MB = BABYLON.MeshBuilder, V = BABYLON.Vector3;
        const calotta = MB.CreateSphere('calotta', { diameter: 2.4, slice: 0.5, segments: 12, sideOrientation: BABYLON.Mesh.DOUBLESIDE }, sc);
        calotta.scaling.y = 0.55;
        calotta.bakeCurrentTransformIntoVertices();
        const p = calotta.getVerticesData(BABYLON.VertexBuffer.PositionKind), n = p.length / 3, c = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
            const spicchio = Math.floor((Math.atan2(p[i * 3], p[i * 3 + 2]) + Math.PI) / (Math.PI / 4)) % 2;
            const col = spicchio ? [0.95, 0.95, 0.97] : [0.86, 0.12, 0.14];
            c[i * 4] = col[0]; c[i * 4 + 1] = col[1]; c[i * 4 + 2] = col[2]; c[i * 4 + 3] = 1;
        }
        calotta.setVerticesData(BABYLON.VertexBuffer.ColorKind, c);
        calotta.position.y = 2.1;
        const pezzi = [calotta];
        [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([x, z]) => {
            const da = new V(x * 0.42, 0.5, z * 0.42), a = new V(x * 0.85, 2.1, z * 0.85);
            const corda = this._colora(MB.CreateTube('f', { path: [da, a], radius: 0.025, tessellation: 4 }, sc), [0.8, 0.8, 0.8]);
            pezzi.push(corda);
        });
        const m = BABYLON.Mesh.MergeMeshes(pezzi, true, true);
        m.name = 'ParacadutePacco';
        const mat = new BABYLON.StandardMaterial('MatParacadutePacco', sc);
        mat.diffuseColor = new BABYLON.Color3(1, 1, 1);
        mat.emissiveColor = new BABYLON.Color3(0.25, 0.25, 0.25);
        mat.specularColor = BABYLON.Color3.Black();
        mat.backFaceCulling = false;
        m.material = mat;
        this._materiali.push(mat);
        return m;
    }

    _quota(x, z, attesa) {
        // quota della superficie (pista o terreno) vicino alla quota attesa, per i ponti e le gallerie
        const pe = this.scena.getPhysicsEngine();
        if (!pe) return attesa;
        const r = this._raggio || (this._raggio = new BABYLON.PhysicsRaycastResult());
        pe.raycastToRef(new BABYLON.Vector3(x, attesa + 4, z), new BABYLON.Vector3(x, attesa - 6, z), r, { collideWith: 3 });
        return r.hasHit ? r.hitPointWorld.y : attesa;
    }

    _bezier(c, u, ris) {
        // punto sulla traiettoria quadratica della cometa
        const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, d = u * u;
        return (ris || new BABYLON.Vector3()).set(a * c.A.x + b * c.B.x + d * c.E.x, a * c.A.y + b * c.B.y + d * c.E.y, a * c.A.z + b * c.B.z + d * c.E.z);
    }

    _lanciaCometa(t) {
        // bersagli davanti ai concorrenti, poi una traiettoria che passa sopra la zona dei lanci
        const V = BABYLON.Vector3, P = this.pista, L = P.linea, n = L.length, passo = P.passo;
        const vivi = this.pacchi.filter(p => p.tPreso === null && p.tScade > t).length;
        let quanti = Math.min(Math.round(this._caso(this.o.pacchiPerCometa)), this.o.pacchiMassimi - vivi);
        if (quanti < 2) return;
        const D = this.o.durataCometa;
        const bersagli = [];
        const lanci = [];
        for (let k = 0; k < quanti; k++) lanci.push(0.18 + 0.66 * (k + Math.random() * 0.8) / quanti);
        const ordine = [...this.o.concorrenti].sort((a, b) => b.concorrente.distanzaTotale - a.concorrente.distanzaTotale);
        for (let k = 0; k < quanti; k++) {
            const c = ordine[k % ordine.length];
            const pos = c.guida.corpo.getAbsolutePosition();
            const pr = P.progresso(pos, c.concorrente._indice);
            const volo = 2.2 + Math.random() * 0.6;
            const v = Math.max(14, c.guida.velocitaAvanti);
            const serve = v * (lanci[k] * D + volo) + 22;
            let i = (pr.indice + Math.round((serve + Math.random() * 150) / passo)) % n;
            let valido = false;
            for (let prova = 0; prova < 14 && !valido; prova++) {
                const a = L[(i - 3 + n) % n], b = L[(i + 3) % n];
                const pendenza = Math.abs(b.y - a.y) / (6 * passo);
                const lontano = bersagli.every(x => BABYLON.Vector3.DistanceSquared(x.punto, L[i]) > 49);
                if (pendenza < 0.05 && lontano) valido = true; else i = (i + Math.round(5 / passo) + 1) % n;
            }
            if (!valido) continue;
            const q = L[(i + 1) % n], dir = q.subtract(L[i]).normalize();
            const destra = new V(dir.z, 0, -dir.x);
            const sullaLinea = c.auto && Math.random() < 0.45 ? c.auto.corda[i] : null;
            const lat = sullaLinea !== null ? sullaLinea : (Math.random() * 2 - 1) * 3.0;
            const punto = L[i].add(destra.scale(lat));
            punto.y = this._quota(punto.x, punto.z, L[i].y) + 0.8;
            bersagli.push({ punto, indice: i, volo, lancio: lanci[k], dir });
        }
        if (!bersagli.length) return;
        const cometa = this._traiettoria(t, D, bersagli[0].dir);
        this.comete.push(cometa);
        const tipo = () => {
            const pr = this.o.probabilita, r = Math.random() * (pr.meno + pr.piu + pr.turbo + pr.guasto);
            if (r < pr.meno) return { tipo: 'meno', valore: -Math.round((0.2 + Math.random() * 1.3) * 20) / 20 };
            if (r < pr.meno + pr.piu) return { tipo: 'piu', valore: Math.round((0.2 + Math.random() * 0.8) * 20) / 20 };
            if (r < pr.meno + pr.piu + pr.turbo) return { tipo: 'turbo', valore: this.o.durataTurbo };
            return { tipo: 'guasto', valore: Math.round((2 + Math.random() * (this.o.guastoMassimo - 2)) * 10) / 10 };
        };
        const primoNuovo = this.pacchi.length;
        bersagli.forEach((b, k) => {
            const t0 = t + b.lancio * D;
            const interesse = {};
            this.o.concorrenti.forEach(c => { interesse[c.chiave] = !!c.auto && Math.random() < this.o.attrazione; });
            this.pacchi.push({
                id: this.pacchi.length, t0, tf: b.volo, P0: this._bezier(cometa, b.lancio), T: b.punto, indice: b.indice,
                colore: Math.floor(Math.random() * CometaRegali.COLORI.length), effetto: tipo(), interesse,
                tAtterra: t0 + b.volo, tScade: t0 + b.volo + this.o.durataPacco, tPreso: null, chi: null, istanze: null, fase: Math.random() * 6.28, lancio: b.lancio
            });
        });
        this._suonoCometa(cometa);
        if (this.o.alLancio) {
            const nuovi = this.pacchi.slice(primoNuovo);
            const tondo = v => Math.round(v * 1000) / 1000;
            this.o.alLancio({ t0: tondo(t), durata: D, pacchi: nuovi.map(p => ({ id: p.id, t0: tondo(p.t0), tf: tondo(p.tf), lancio: tondo(p.lancio), T: [tondo(p.T.x), tondo(p.T.y), tondo(p.T.z)], indice: p.indice, colore: p.colore, effetto: p.effetto, fase: tondo(p.fase) })) });
        }
    }

    _traiettoria(t, D, direzione) {
        // passaggio calcolato sullo schermo del giocatore: entra da un lato al 29% dell'altezza, esce dall'altro al 40%
        const V = BABYLON.Vector3;
        const tuo = this.o.concorrenti.find(c => c.giocatore) || this.o.concorrenti[0];
        const cam = this.scena.activeCamera, motore = this.scena.getEngine();
        const lato = Math.random() < 0.5 ? -1 : 1;
        const v = Math.max(0, tuo.guida.velocitaAvanti);
        const fronte = cam ? cam.getForwardRay(1).direction.clone() : (direzione || V.Forward()).clone();
        fronte.y = 0; fronte.normalize();
        const tela = motore.getRenderingCanvas(), W = tela.clientWidth || motore.getRenderWidth(), H = tela.clientHeight || motore.getRenderHeight();
        const punto = (fx, fy, distanza, anticipo) => {
            // punto della scena che cade nella frazione (fx, fy) dello schermo, spostato in avanti di quanto avanzera' la camera
            if (!cam) return tuo.guida.corpo.getAbsolutePosition().add(fronte.scale(distanza)).add(new V(0, 12, 0));
            const raggio = this.scena.createPickingRay(fx * W, fy * H, BABYLON.Matrix.Identity(), cam);
            return raggio.origin.add(raggio.direction.scale(distanza)).add(fronte.scale(anticipo));
        };
        const sx = lato < 0 ? -0.2 : 1.2, dx = lato < 0 ? 1.2 : -0.2;
        const A = punto(sx, 0.29, 420, 0), E = punto(dx, 0.4, 320, v * D);
        const meta = punto(0.5, 0.33, 330, v * D * 0.5);
        const cometa = {
            t0: t, durata: D, lato: -lato,
            A, E, B: meta.scale(2).subtract(A.add(E).scale(0.5))
        };
        return cometa;
    }

    _posizionePacco(p, t, ris) {
        // lancio con arco rapido, paracadute che si apre, posa e piccolo dondolio a terra
        const u = (t - p.t0) / p.tf;
        const V = BABYLON.Vector3, out = ris || new V();
        if (u < 1) {
            const h = 1 - Math.pow(1 - u, 2.2);
            const salto = u < 0.25 ? Math.sin(u / 0.25 * Math.PI) * 4 : 0;
            out.set(p.P0.x + (p.T.x - p.P0.x) * h, p.T.y + (p.P0.y - p.T.y) * Math.pow(1 - u, 1.6) + salto, p.P0.z + (p.T.z - p.P0.z) * h);
        } else {
            out.set(p.T.x, p.T.y + 0.07 * Math.sin((t - p.tAtterra) * 2.4 + p.fase), p.T.z);
        }
        return out;
    }

    _aggiorna() {
        // gioco dal vivo (lanci, prese, effetti) e disegno all'orario corrente o a quello del replay
        const live = !this.o.inReplay();
        const t = live ? this.o.orologio() : this.o.tempoReplay();
        if (live) this._gioca(t);
        this._disegna(t, live);
        this._tPrima = t;
    }

    _gioca(t) {
        // cometa a intervalli, raccolta dei pacchi, potenziamenti sulla guida, richiamo dei pacchi per l'avversario automatico
        if (this.attivo && this.o.generatore && t >= this._prossima) {
            this._lanciaCometa(t);
            this._prossima = t + this._caso(this.o.intervallo);
        }
        const V = BABYLON.Vector3, tmp = this._tmp || (this._tmp = new V());
        for (const p of this.pacchi) {
            if (p.tPreso !== null || t < p.t0 || t > p.tScade) continue;
            if ((t - p.t0) / p.tf < 0.8) continue;
            this._posizionePacco(p, t, tmp);
            if (p.richiesto) continue;
            for (const c of this.o.concorrenti) {
                if (c.remoto) continue;
                const q = c.guida.corpo.getAbsolutePosition();
                const dx = q.x - tmp.x, dz = q.z - tmp.z;
                if (dx * dx + dz * dz < 2.2 * 2.2 && Math.abs(q.y - tmp.y) < 2.6) {
                    if (this.o.arbitro) { p.richiesto = true; this.o.arbitro(p, c); }
                    else this._prendi(p, c, t, tmp);
                    break;
                }
            }
        }
        for (const c of this.o.concorrenti) {
            if (c.remoto) continue;
            const e = this._effettoAttivo(c.chiave, t);
            const g = c.guida;
            const attivo = this._effettoAttivo(c.chiave, t);
            if (!attivo) g.potenziamento = null;
            else if (attivo.tipo === 'turbo') g.potenziamento = { tipo: 'turbo', velocita: this.o.velocitaTurbo, accelerazione: 22 };
            else {
                const singhiozzo = Math.sin((t - attivo.t0) * 23) > 0.55 ? 0.35 : 0.06;
                g.potenziamento = { tipo: 'guasto', spinta: singhiozzo, aria: 2.2 };
            }
            if (c.auto) c.auto.richiamo = this._richiamo(c, t);
        }
    }

    _richiamo(c, t) {
        // pacco interessante piu' vicino davanti all'avversario automatico, che arrivera' a terra prima di lui
        const P = this.pista, n = P.linea.length, i = c.concorrente._indice;
        if (i === undefined) return null;
        const v = Math.max(8, c.guida.velocitaAvanti);
        let scelto = null, migliore = 1e9;
        for (const p of this.pacchi) {
            if (p.tPreso !== null || !p.interesse[c.chiave] || t > p.tScade - 1) continue;
            const davanti = (((p.indice - i) % n) + n) % n * P.passo;
            if (davanti < 3 || davanti > 90) continue;
            if (p.tAtterra > t + davanti / v + 0.6) continue;
            if (davanti < migliore) { migliore = davanti; scelto = p; }
        }
        return scelto ? { posizione: scelto.T, indice: scelto.indice } : null;
    }

    _effettoAttivo(chiave, t) {
        // effetto in corso per un concorrente all'orario t
        for (let k = this.effetti.length - 1; k >= 0; k--) {
            const e = this.effetti[k];
            if (e.chiave === chiave && t >= e.t0 && t < e.t1) return e;
        }
        return null;
    }

    _prendi(p, c, t, dove) {
        // effetto del pacco sul concorrente che l'ha toccato
        p.tPreso = t;
        p.chi = c.chiave;
        const ef = p.effetto;
        if (ef.tipo === 'meno' || ef.tipo === 'piu') this.bonus[c.chiave] = Math.round((this.bonus[c.chiave] + ef.valore) * 100) / 100;
        else {
            const prima = this._effettoAttivo(c.chiave, t);
            if (prima) { prima.t1 = t; this._fermaSuono(c.chiave); }
            this.effetti.push({ chiave: c.chiave, tipo: ef.tipo, t0: t, t1: t + ef.valore });
        }
        if (c.giocatore) this._suonoPresa(ef);
        if (this.o.etichette) this._etichetta(dove.clone(), c, ef);
        if (this.o.alRegalo) this.o.alRegalo(c, ef);
    }

    testoEffetto(ef) {
        // etichetta breve dell'effetto
        const sec = v => (v < 0 ? '−' : '+') + Math.abs(v).toFixed(2).replace('.', ',') + ' s';
        if (ef.tipo === 'meno' || ef.tipo === 'piu') return sec(ef.valore);
        return ef.tipo === 'turbo' ? 'TURBO!' : 'GUASTO!';
    }

    _schermo(p) {
        // proiezione di un punto della scena nelle coordinate della pagina
        const cam = this.scena.activeCamera, motore = this.scena.getEngine();
        if (!cam) return null;
        const w = motore.getRenderWidth(), h = motore.getRenderHeight();
        const s = BABYLON.Vector3.Project(p, BABYLON.Matrix.IdentityReadOnly, this.scena.getTransformMatrix(), cam.viewport.toGlobal(w, h));
        if (s.z < 0 || s.z > 1) return null;
        const r = motore.getRenderingCanvas().getBoundingClientRect();
        return { x: r.left + s.x / w * r.width, y: r.top + s.y / h * r.height };
    }

    _etichetta(dove, c, ef) {
        // scritta che sale dal pacco preso
        dove.y += 1.2;
        const s = this._schermo(dove);
        if (!s || s.x < -40 || s.x > innerWidth + 40 || s.y < -40 || s.y > innerHeight + 40) return;
        const el = document.createElement('div');
        el.className = 'etichetta-regalo ' + ef.tipo + (c.giocatore ? '' : ' altrui');
        el.textContent = (c.giocatore ? '' : c.nome + ' ') + this.testoEffetto(ef);
        el.style.left = s.x.toFixed(0) + 'px';
        el.style.top = s.y.toFixed(0) + 'px';
        this.strato.appendChild(el);
        setTimeout(() => el.remove(), 1700);
    }

    _istanze(p) {
        // pacco, paracadute e raggio di luce: istanze dei modelli
        if (p.istanze) return p.istanze;
        const k = p.id;
        p.istanze = {
            pacco: this.modelliPacco[p.colore].createInstance('Pacco' + k),
            paracadute: this.modelloParacadute.createInstance('Paracadute' + k),
            raggio: this.modelloRaggio.createInstance('Raggio' + k)
        };
        Object.values(p.istanze).forEach(m => { m.isPickable = false; m.rotationQuaternion = null; });
        p.istanze.raggio.billboardMode = BABYLON.Mesh.BILLBOARDMODE_Y;
        return p.istanze;
    }

    _libera(p) {
        // istanze eliminate quando il pacco esce di scena
        if (!p.istanze) return;
        Object.values(p.istanze).forEach(m => m.dispose());
        p.istanze = null;
    }

    _disegna(t, live) {
        // cometa, pacchi ed effetti come erano all'orario t
        this._disegnaCometa(t);
        const V = BABYLON.Vector3, liscio = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
        const pulsa = 0.16 + 0.12 * Math.sin(t * 5);
        this.modelliPacco.forEach(m => m.material.emissiveColor.set(pulsa, pulsa, pulsa));
        for (const p of this.pacchi) {
            const fine = p.tPreso !== null ? p.tPreso + 0.35 : p.tScade + 0.45;
            if (t < p.t0 || t > fine) { this._libera(p); continue; }
            const ist = this._istanze(p);
            const pos = this._posizionePacco(p, t, ist.pacco.position);
            const u = (t - p.t0) / p.tf;
            let scala = 1.45;
            if (u < 0.12) scala *= 0.25 + u / 0.12 * 0.75;
            if (u >= 1) scala *= 1 + 0.22 * Math.exp(-(t - p.tAtterra) * 8) * Math.cos((t - p.tAtterra) * 22);
            let alfa = 1;
            if (p.tPreso !== null && t >= p.tPreso) { const k = (t - p.tPreso) / 0.35; scala *= 1 + k * 0.7; alfa = 1 - k; }
            else if (t > p.tScade) { const k = (t - p.tScade) / 0.45; scala *= 1 - k; }
            const dondola = u < 1 ? Math.sin(t * 3.2 + p.fase) * 0.28 * liscio(0.25, 0.4, u) : 0;
            ist.pacco.scaling.setAll(Math.max(0.01, scala * (alfa > 0 ? 1 : 0.01)));
            ist.pacco.rotation.set(dondola * 0.6, (t - p.t0) * (u < 1 ? 2.5 : 0.9) + p.fase, dondola);
            ist.pacco.isVisible = alfa > 0.02;
            const aperto = u < 1 ? liscio(0.25, 0.42, u) * (1 - liscio(0.93, 1, u)) : 0;
            ist.paracadute.isVisible = aperto > 0.02;
            if (aperto > 0.02) {
                ist.paracadute.position.copyFrom(pos);
                ist.paracadute.position.y += 0.1;
                ist.paracadute.scaling.set(aperto, aperto, aperto);
                ist.paracadute.rotation.set(dondola * 0.6, ist.pacco.rotation.y * 0.3, dondola);
            }
            const luce = u >= 0.7 ? liscio(0.7, 1, u) * (p.tPreso !== null && t >= p.tPreso ? alfa : 1) * (t > p.tScade ? 1 - (t - p.tScade) / 0.45 : 1) : 0;
            ist.raggio.isVisible = luce > 0.02;
            if (luce > 0.02) {
                ist.raggio.position.set(pos.x, p.T.y - 0.6, pos.z);
                ist.raggio.scaling.set(1, luce * (0.85 + 0.15 * Math.sin(t * 6 + p.fase)), 1);
            }
            if (this._tPrima !== null && p.tPreso !== null && this._tPrima < p.tPreso && t >= p.tPreso && t - p.tPreso < 0.5) this._scoppio(pos);
        }
        let tuoTurbo = false, tuoGuasto = false;
        for (const c of this.o.concorrenti) {
            const e = this._effettoAttivo(c.chiave, t), pc = this.perConcorrente[c.chiave];
            const turbo = e && e.tipo === 'turbo', guasto = e && e.tipo === 'guasto';
            pc.turbo.emitRate = turbo ? (this.o.ridotta ? 140 : 300) : 0;
            pc.fumo.emitRate = guasto ? (this.o.ridotta ? 22 : 45) : 0;
            if (c.giocatore) { tuoTurbo = !!turbo; tuoGuasto = !!guasto; }
        }
        document.body.classList.toggle('regalo-turbo', tuoTurbo);
        document.body.classList.toggle('regalo-guasto', tuoGuasto);
        const cam = this.scena.activeCamera;
        const dt = Math.min(0.1, this.scena.getEngine().getDeltaTime() / 1000);
        this._fov += ((tuoTurbo ? 0.24 : 0) - this._fov) * (1 - Math.exp(-dt / (tuoTurbo ? 0.35 : 0.6)));
        if (cam && this._fov > 0.002) cam.fov += this._fov;
    }

    _scoppio(pos) {
        // coriandoli dal pacco preso
        this.coriandoli.forEach(p => { p.emitter = pos.clone(); p.manualEmitCount = this.o.ridotta ? 40 : 90; });
    }

    _disegnaCometa(t) {
        // testa, aloni, scia, luce sulla neve, lampo sulla pagina
        const V = BABYLON.Vector3;
        const c = this.comete.find(x => t >= x.t0 - 0.05 && t < x.t0 + x.durata + 0.6);
        const visibili = [this.testa, this.alone, this.aloneLargo, this.lucePrato, ...this.scieCometa.map(s => s.mesh)];
        if (!c) {
            if (this.testa.isVisible) visibili.forEach(m => { m.isVisible = false; });
            this.scintille.emitRate = 0;
            this.lampo.style.opacity = '0';
            return;
        }
        const u = (t - c.t0) / c.durata;
        const liscio = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
        const vis = liscio(-0.02, 0.1, u) * (1 - liscio(0.9, 1.0, u));
        const testa = this._bezier(c, Math.min(1, Math.max(0, u)), this.testa.position);
        this.testa.isVisible = vis > 0.01;
        this.testa.scaling.setAll(0.6 + 0.4 * vis);
        this.alone.position.copyFrom(testa);
        this.alone.scaling.setAll(40 * vis * (0.92 + 0.08 * Math.sin(t * 30)));
        this.aloneLargo.position.copyFrom(testa);
        this.aloneLargo.scaling.setAll(90 * vis);
        this.alone.isVisible = this.aloneLargo.isVisible = vis > 0.01;
        const terra = this.pista.quotaTerreno(testa.x, testa.z);
        const quota = terra === null ? testa.y - 60 : terra;
        const vicinanza = Math.max(0, 1 - (testa.y - quota) / 60);
        this.lucePrato.isVisible = vis * vicinanza > 0.02;
        this.lucePrato.position.set(testa.x, quota + 0.3, testa.z);
        this.lucePrato.scaling.setAll(18 + 22 * (1 - vicinanza));
        this.lucePrato.visibility = vis * vicinanza;
        const cam = this.scena.activeCamera;
        const occhio = cam ? cam.globalPosition : new V(0, 0, 0);
        this.scieCometa.forEach((s, k) => {
            const largo = k === 0 ? 14 : 4.5, coda = k === 0 ? 0.36 : 0.2;
            const p = new V(), q = new V();
            for (let j = 0; j < s.n; j++) {
                const f = j / (s.n - 1);
                const uj = Math.max(0, Math.min(1, u - f * coda));
                this._bezier(c, uj, p);
                this._bezier(c, Math.min(1, uj + 0.01), q);
                const dir = q.subtract(p).normalize();
                const lato = V.Cross(dir, occhio.subtract(p)).normalize().scale(largo * Math.pow(1 - f, 0.7) * (0.4 + 0.6 * vis));
                s.pos[j * 6] = p.x + lato.x; s.pos[j * 6 + 1] = p.y + lato.y; s.pos[j * 6 + 2] = p.z + lato.z;
                s.pos[j * 6 + 3] = p.x - lato.x; s.pos[j * 6 + 4] = p.y - lato.y; s.pos[j * 6 + 5] = p.z - lato.z;
                const a = Math.pow(1 - f, 1.5) * vis * (u - f * coda < 0 ? 0 : 1);
                for (let l = 0; l < 2; l++) { const b = (j * 2 + l) * 4; s.col[b] = 1; s.col[b + 1] = 1; s.col[b + 2] = 1; s.col[b + 3] = a; }
            }
            s.mesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind, s.pos);
            s.mesh.updateVerticesData(BABYLON.VertexBuffer.ColorKind, s.col);
            s.mesh.isVisible = vis > 0.01;
        });
        this.scintille.emitter = testa.clone();
        this.scintille.emitRate = vis > 0.05 ? (this.o.ridotta ? 160 : 340) : 0;
        const s = this._schermo(testa);
        if (s) {
            const dist = cam ? V.Distance(occhio, testa) : 300;
            const forza = vis * Math.min(1, 140 / Math.max(60, dist)) * 0.95;
            this.lampo.style.setProperty('--x', s.x.toFixed(0) + 'px');
            this.lampo.style.setProperty('--y', s.y.toFixed(0) + 'px');
            this.lampo.style.opacity = forza.toFixed(3);
        } else this.lampo.style.opacity = (vis * 0.12).toFixed(3);
    }

    aggiungiEventi(ev) {
        // comete e pacchi generati da chi ospita la gara in rete: traiettoria ricalcolata per la propria camera
        if (!this.attivo || !ev || !Array.isArray(ev.pacchi)) return;
        const V = BABYLON.Vector3, t = this.o.orologio();
        const D = +ev.durata || this.o.durataCometa;
        const t0 = Math.max(t - 0.2, +ev.t0 || t);
        const primo = ev.pacchi[0];
        const verso = primo ? new V(primo.T[0], 0, primo.T[2]).subtract(new V(this.o.concorrenti[0].guida.corpo.position.x, 0, this.o.concorrenti[0].guida.corpo.position.z)).normalize() : V.Forward();
        const cometa = this._traiettoria(t0, D, verso);
        this.comete.push(cometa);
        for (const q of ev.pacchi.slice(0, 16)) {
            if (!q || !Array.isArray(q.T) || this.pacchi.some(p => p.id === q.id)) continue;
            const lancio = Math.min(1, Math.max(0, +q.lancio || 0.5));
            const tp0 = t0 + lancio * D, tf = Math.min(4, Math.max(1, +q.tf || 2.4));
            const tipi = ['meno', 'piu', 'turbo', 'guasto'];
            const effetto = q.effetto && tipi.indexOf(q.effetto.tipo) >= 0 ? { tipo: q.effetto.tipo, valore: +q.effetto.valore || 0 } : { tipo: 'meno', valore: -0.5 };
            this.pacchi.push({
                id: q.id | 0, t0: tp0, tf, P0: this._bezier(cometa, lancio), T: new V(+q.T[0], +q.T[1], +q.T[2]), indice: q.indice | 0,
                colore: Math.abs(q.colore | 0) % CometaRegali.COLORI.length, effetto, interesse: {},
                tAtterra: tp0 + tf, tScade: tp0 + tf + this.o.durataPacco, tPreso: null, chi: null, istanze: null, fase: +q.fase || 0, lancio
            });
        }
        this._suonoCometa(cometa);
    }

    confermaPresa(id, chiave) {
        // l'arbitro ha deciso chi ha preso il pacco
        const p = this.pacchi.find(x => x.id === id);
        const c = this.o.concorrenti.find(x => x.chiave === chiave);
        if (!p || !c || p.tPreso !== null) return;
        const t = this.o.orologio();
        const dove = this._posizionePacco(p, Math.max(t, p.t0), new BABYLON.Vector3());
        this._prendi(p, c, t, dove);
    }

    bonusDi(chiave) {
        // secondi da sommare al tempo totale del concorrente (negativi = regalo)
        return this.bonus[chiave] || 0;
    }

    ferma() {
        // primo arrivato: niente piu' comete, i pacchi a terra spariscono
        if (!this.attivo) return;
        this.attivo = false;
        const t = this.o.orologio();
        this.pacchi.forEach(p => { if (p.tPreso === null && p.tScade > t) p.tScade = Math.max(t, p.t0 + 0.01); });
        this.o.concorrenti.forEach(c => { if (c.auto) c.auto.richiamo = null; });
    }

    _audio() {
        // uscita audio della cometa, creata alla prima occorrenza
        const ctx = this.o.contesto();
        if (!ctx || ctx.state === 'closed') return null;
        if (ctx.state !== 'running') { try { ctx.resume(); } catch (e) { } }
        if (!this._uscita || this._uscita.context !== ctx) {
            this._uscita = ctx.createGain();
            this._uscita.gain.value = this.o.volume;
            this._uscita.connect(ctx.destination);
            const n = ctx.sampleRate * 2, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
            for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
            this._rumore = b;
        }
        return ctx;
    }

    _campana(ctx, uscita, t, f, vol, durata) {
        // tintinnio con parziali inarmoniche
        [[1, 1], [2.76, 0.4], [5.4, 0.18]].forEach(([r, a]) => {
            if (f * r > 15000) return;
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.frequency.value = f * r;
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(vol * a, t + 0.004);
            g.gain.exponentialRampToValueAtTime(0.0001, t + durata / (1 + r * 0.35));
            o.connect(g).connect(uscita);
            o.start(t); o.stop(t + durata + 0.05);
        });
    }

    _soffio(ctx, t, durata, da, a, picco, vol, uscita, q = 0.9) {
        // rumore filtrato con frequenza che sale e scende
        const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        s.buffer = this._rumore; s.loop = true;
        f.type = 'bandpass'; f.Q.value = q;
        f.frequency.setValueAtTime(da, t);
        f.frequency.exponentialRampToValueAtTime(picco, t + durata * 0.48);
        f.frequency.exponentialRampToValueAtTime(a, t + durata);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + durata * 0.45);
        g.gain.exponentialRampToValueAtTime(0.0001, t + durata);
        s.connect(f).connect(g).connect(uscita);
        s.start(t); s.stop(t + durata + 0.05);
        return g;
    }

    _suonoCometa(c) {
        // sibilo che attraversa lo stereo, rombo profondo al passaggio e pioggia di campanelle
        const ctx = this._audio();
        if (!ctx) return;
        const t = ctx.currentTime + 0.02, D = c.durata;
        const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        const via = pan || this._uscita;
        if (pan) {
            pan.pan.setValueAtTime(-0.85 * c.lato, t);
            pan.pan.linearRampToValueAtTime(0.85 * c.lato, t + D);
            pan.connect(this._uscita);
        }
        this._soffio(ctx, t, D + 0.4, 260, 420, 2100, 0.55, via, 1.1);
        this._soffio(ctx, t + 0.1, D, 1800, 2600, 7000, 0.12, via, 2.5);
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.setValueAtTime(70, t + D * 0.35);
        o.frequency.exponentialRampToValueAtTime(34, t + D * 0.35 + 1.2);
        g.gain.setValueAtTime(0.0001, t + D * 0.3);
        g.gain.exponentialRampToValueAtTime(0.5, t + D * 0.42);
        g.gain.exponentialRampToValueAtTime(0.0001, t + D * 0.42 + 1.3);
        o.connect(g).connect(this._uscita);
        o.start(t + D * 0.3); o.stop(t + D + 1.5);
        for (let k = 0; k < 16; k++) this._campana(ctx, via, t + 0.3 + Math.random() * D, 1900 + Math.random() * 3600, 0.05 + Math.random() * 0.06, 0.5);
    }

    _suonoPresa(ef) {
        // suono di chi apre il pacco: sale per i regali, scende per i secondi in piu', soffio per il turbo, scoppiettii per il guasto
        const ctx = this._audio();
        if (!ctx) return;
        const t = ctx.currentTime + 0.01, out = this._uscita, nota = n => 440 * Math.pow(2, (n - 69) / 12);
        if (ef.tipo === 'meno') {
            [84, 88, 91, 96].forEach((n, k) => this._campana(ctx, out, t + k * 0.055, nota(n), 0.32, 0.9));
        } else if (ef.tipo === 'piu') {
            [67, 66, 65, 62].forEach((n, k) => {
                const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
                o.type = 'sawtooth'; o.frequency.setValueAtTime(nota(n), t + k * 0.16);
                if (k === 3) o.frequency.linearRampToValueAtTime(nota(n) * 0.94, t + k * 0.16 + 0.45);
                f.type = 'lowpass'; f.frequency.value = 1800;
                g.gain.setValueAtTime(0.0001, t + k * 0.16);
                g.gain.linearRampToValueAtTime(0.42, t + k * 0.16 + 0.02);
                g.gain.exponentialRampToValueAtTime(0.0001, t + k * 0.16 + (k === 3 ? 0.55 : 0.15));
                o.connect(f).connect(g).connect(out);
                o.start(t + k * 0.16); o.stop(t + k * 0.16 + 0.6);
            });
        } else if (ef.tipo === 'turbo') {
            this._soffio(ctx, t, 0.9, 300, 3000, 2600, 0.85, out, 1.4);
            const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
            o.type = 'sawtooth'; o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(620, t + 0.7);
            f.type = 'lowpass'; f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(4000, t + 0.7);
            g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.26, t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
            o.connect(f).connect(g).connect(out);
            o.start(t); o.stop(t + 1);
            const vento = ctx.createBufferSource(), fv = ctx.createBiquadFilter(), gv = ctx.createGain();
            vento.buffer = this._rumore; vento.loop = true;
            fv.type = 'highpass'; fv.frequency.value = 900;
            gv.gain.setValueAtTime(0.0001, t); gv.gain.exponentialRampToValueAtTime(0.16, t + 0.8);
            gv.gain.setValueAtTime(0.16, t + ef.valore - 0.6); gv.gain.exponentialRampToValueAtTime(0.0001, t + ef.valore);
            vento.connect(fv).connect(gv).connect(out);
            vento.start(t); vento.stop(t + ef.valore + 0.05);
            this._suoniVivi.push({ chiave: 'giocatore', guadagno: gv, sorgente: vento });
        } else {
            for (let k = 0; k < 12; k++) {
                const tk = t + k * (ef.valore / 12) * (0.6 + Math.random() * 0.8);
                const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
                s.buffer = this._rumore; s.playbackRate.value = 0.5;
                f.type = 'lowpass'; f.frequency.value = 500 + Math.random() * 500;
                g.gain.setValueAtTime(0.0001, tk); g.gain.exponentialRampToValueAtTime(0.5, tk + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, tk + 0.12);
                s.connect(f).connect(g).connect(out);
                s.start(tk, Math.random()); s.stop(tk + 0.14);
            }
            this._campana(ctx, out, t, 330, 0.25, 0.6);
            this._campana(ctx, out, t + 0.03, 277, 0.2, 0.6);
        }
    }

    _fermaSuono(chiave) {
        // turbo interrotto dal freno: il vento si spegne subito
        const ctx = this.o.contesto();
        this._suoniVivi = this._suoniVivi.filter(s => {
            if (s.chiave !== chiave) return true;
            try { const t = ctx.currentTime; s.guadagno.gain.cancelScheduledValues(t); s.guadagno.gain.setValueAtTime(s.guadagno.gain.value, t); s.guadagno.gain.exponentialRampToValueAtTime(0.0001, t + 0.25); s.sorgente.stop(t + 0.3); } catch (e) { }
            return false;
        });
    }

    distruggi() {
        // rimozione completa
        this.scena.onBeforeRenderObservable.remove(this._osservatore);
        this._fermaSuono('giocatore');
        this.o.concorrenti.forEach(c => { if (c.guida) c.guida.potenziamento = null; if (c.auto) c.auto.richiamo = null; });
        this.pacchi.forEach(p => this._libera(p));
        this.particelle.forEach(p => p.dispose(false));
        this._mesh.forEach(m => m.dispose());
        this._materiali.forEach(m => m.dispose(false, false));
        [this.texPunto, this.texScia, this.texRaggio].forEach(t => t.dispose());
        if (this._uscita) { try { this._uscita.disconnect(); } catch (e) { } }
        this.strato.remove();
        document.body.classList.remove('regalo-turbo', 'regalo-guasto');
    }
}

if (typeof window !== 'undefined') window.CometaRegali = CometaRegali;
