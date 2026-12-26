/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * PaesaggioNatale.js v1.1 - villaggi, boschi, decorazioni, montagne, cielo e atmosfera giorno/notte attorno alla pista
 */

class PaesaggioNatale {

    static async carica(scena, cartella, fileGlb, fileJson, opzioni = {}) {
        // glb dei prototipi + json delle istanze
        const [ris, dati] = await Promise.all([
            BABYLON.SceneLoader.ImportMeshAsync('', cartella, fileGlb, scena),
            fetch(cartella + fileJson).then(r => { if (!r.ok) throw new Error('paesaggio json ' + r.status); return r.json(); })
        ]);
        return new PaesaggioNatale(scena, ris, dati, opzioni);
    }

    static get INGOMBRI() {
        // raggio e altezza (scala 1) degli oggetti che possono coprire la pista alle telecamere
        return {
            Abete_A: [2.6, 8.2], Abete_B: [2.1, 9.1], Abete_C: [2.5, 8.4], Abete_Luci: [2.6, 8.2], AlberoNatale: [2.2, 8.8],
            LampionePista: [0.3, 4.2], Renna_Luci: [0.8, 2.6],
            Casetta_A: [4.6, 7.2], Casetta_B: [3.8, 6.6], Palo: [0.3, 5.7], Lampione: [0.3, 3.9], SlittaFerma: [1.2, 1.5]
        };
    }

    static get ATMOSFERE() {
        // luci, nebbia e cielo
        return {
            giorno: {
                sfondo: [0.70, 0.80, 0.93], nebbia: [0.78, 0.85, 0.95], zenit: '#6f9fdc', orizzonte: '#c7d9f2',
                cielo: { intensita: 0.75, colore: [1, 1, 1], terra: [0.55, 0.6, 0.72] },
                sole: { direzione: [-0.45, -1, 0.35], intensita: 1.6, colore: [1, 0.98, 0.94] },
                luci: 0.7, lucine: 1.0, pozze: 0, stelle: false, luna: false, bagliore: 0.55, fumo: [0.86, 0.87, 0.9]
            },
            tramonto: {
                sfondo: [0.55, 0.42, 0.52], nebbia: [0.62, 0.50, 0.58], zenit: '#2d3f7a', orizzonte: '#f0a072',
                cielo: { intensita: 0.6, colore: [1, 0.86, 0.8], terra: [0.36, 0.3, 0.42] },
                sole: { direzione: [-0.8, -0.32, 0.5], intensita: 1.25, colore: [1, 0.7, 0.48] },
                luci: 1.1, lucine: 1.3, pozze: 0.45, stelle: false, luna: false, bagliore: 0.85, fumo: [0.8, 0.7, 0.72]
            },
            notte: {
                sfondo: [0.05, 0.08, 0.18], nebbia: [0.11, 0.16, 0.31], zenit: '#030a24', orizzonte: '#1c3266',
                cielo: { intensita: 0.62, colore: [0.6, 0.7, 1], terra: [0.2, 0.22, 0.36] },
                sole: { direzione: [-0.5, -0.62, -0.6], intensita: 1.05, colore: [0.72, 0.8, 1] },
                luci: 1.4, lucine: 1.65, pozze: 1, stelle: true, luna: true, bagliore: 1.15, fumo: [0.6, 0.63, 0.72]
            }
        };
    }

    constructor(scena, ris, dati, opzioni = {}) {
        // materiali condivisi, istanze sottili ordinate per rango, oggetti statici
        this.scena = scena;
        this.dati = dati;
        this.o = Object.assign({ atmosfera: 'notte', densita: 1, cielo: null, sole: null, fumoCamini: true, raggioCielo: 1500 }, opzioni);
        this.mesh = [];
        this.lucine = [];
        this.gruppi = {};
        this.statiche = [];
        this._tempo = 0;
        this._preparaMateriali();
        const radice = ris.meshes.find(m => m.name === '__root__');
        ris.meshes.forEach(m => {
            if (m === radice || !m.getTotalVertices || m.getTotalVertices() === 0) return;
            const M = m.computeWorldMatrix(true).clone();
            m.parent = null;
            m.position.setAll(0); m.rotationQuaternion = null; m.rotation.setAll(0); m.scaling.setAll(1);
            m.bakeTransformIntoVertices(M);
            m.refreshBoundingInfo();
            m.isPickable = false;
            m.receiveShadows = false;
            this.mesh.push(m);
        });
        if (radice) radice.dispose(false, false);
        this._palette();
        this.mesh.forEach(m => this._assegnaMateriale(m));
        this.mesh.forEach(m => {
            const nome = m.name.replace(/_primitive\d+$/, '');
            if (/^Proto_/.test(nome)) {
                const chiave = nome.replace(/^Proto_/, '').replace(/_(Luce|LucineA|LucineB)$/, '');
                (this.gruppi[chiave] = this.gruppi[chiave] || { mesh: [], istanze: null }).mesh.push(m);
            } else {
                this.statiche.push(m);
                m.freezeWorldMatrix();
            }
        });
        this.montagne = this.statiche.find(m => /^Montagne/.test(m.name)) || null;
        if (this.montagne) {
            this.montagne.material = this.matMontagne;
            this._posMontagne = this.montagne.getVerticesData(BABYLON.VertexBuffer.PositionKind).slice();
        }
        this._istanze();
        this._pozze();
        this._cielo();
        this._fumo();
        this.impostaDensita(this.o.densita);
        this.impostaAtmosfera(this.o.atmosfera);
        this._osservatore = scena.onBeforeRenderObservable.add(() => this._aggiorna());
    }

    _preparaMateriali() {
        // opaco a colori per vertice, luci fisse e lucine intermittenti a tavolozza
        const sc = this.scena;
        const opaco = new BABYLON.StandardMaterial('PaesaggioOpaco', sc);
        opaco.diffuseColor = BABYLON.Color3.White();
        opaco.specularColor = new BABYLON.Color3(0.04, 0.04, 0.05);
        opaco.maxSimultaneousLights = 2;
        this.matOpaco = opaco;
        const monti = opaco.clone('PaesaggioMontagne');
        monti.fogEnabled = false;
        this.matMontagne = monti;
        const luce = (nome) => {
            // pbr: il colore emissivo moltiplica la tavolozza, cosi' anche il bagliore prende il colore della lampadina
            const m = new BABYLON.PBRMaterial(nome, sc);
            m.albedoColor = BABYLON.Color3.Black();
            m.metallic = 0; m.roughness = 1;
            m.emissiveColor = BABYLON.Color3.White();
            m.emissiveIntensity = 1;
            m.disableLighting = true;
            m.environmentIntensity = 0;
            return m;
        };
        this.matLuce = luce('PaesaggioLuce');
        this.matLucineA = luce('PaesaggioLucineA');
        this.matLucineB = luce('PaesaggioLucineB');
    }

    static _colori(m) {
        // colori per vertice sempre in RGBA, qualunque sia il formato del glb (RGB o RGBA)
        const vb = m.getVertexBuffer(BABYLON.VertexBuffer.ColorKind);
        if (!vb) return null;
        const c = m.getVerticesData(BABYLON.VertexBuffer.ColorKind), k = vb.getSize();
        if (k === 4) return c;
        const n = c.length / k, out = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) { out[i * 4] = c[i * k]; out[i * 4 + 1] = c[i * k + 1]; out[i * 4 + 2] = c[i * k + 2]; out[i * 4 + 3] = 1; }
        return out;
    }

    _palette() {
        // i colori delle luci diventano una tavolozza: il bagliore usa la texture emissiva, non i colori per vertice
        const colori = new Map();
        const chiave = (r, g, b) => (Math.round(r * 31) << 10) | (Math.round(g * 31) << 5) | Math.round(b * 31);
        const luminose = this.mesh.filter(m => /_Luce$|_Lucine[AB]$/.test(m.name.replace(/_primitive\d+$/, '')));
        luminose.forEach(m => {
            const c = PaesaggioNatale._colori(m);
            if (!c) return;
            for (let i = 0; i < c.length; i += 4) {
                const k = chiave(c[i], c[i + 1], c[i + 2]);
                if (!colori.has(k)) colori.set(k, [c[i], c[i + 1], c[i + 2]]);
            }
        });
        const elenco = [...colori.keys()];
        const larghezza = Math.max(1, elenco.length);
        const tex = new BABYLON.DynamicTexture('PaesaggioTavolozza', { width: larghezza, height: 1 }, this.scena, false, BABYLON.Texture.NEAREST_SAMPLINGMODE);
        const ctx = tex.getContext();
        elenco.forEach((k, i) => {
            const [r, g, b] = colori.get(k).map(v => Math.round(255 * Math.pow(Math.min(1, v), 1 / 2.2)));
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(i, 0, 1, 1);
        });
        tex.update(false);
        tex.wrapU = tex.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
        [this.matLuce, this.matLucineA, this.matLucineB].forEach(m => { m.emissiveTexture = tex; });
        luminose.forEach(m => {
            const c = PaesaggioNatale._colori(m);
            if (!c) return;
            const n = c.length / 4, uv = new Float32Array(n * 2);
            for (let i = 0; i < n; i++) {
                const k = chiave(c[i * 4], c[i * 4 + 1], c[i * 4 + 2]);
                uv[i * 2] = (elenco.indexOf(k) + 0.5) / larghezza;
                uv[i * 2 + 1] = 0.5;
            }
            m.setVerticesData(BABYLON.VertexBuffer.UVKind, uv, false, 2);
            m.removeVerticesData(BABYLON.VertexBuffer.ColorKind);
            this.lucine.push(m);
        });
        this.mesh.filter(m => !luminose.includes(m)).forEach(m => {
            const c = PaesaggioNatale._colori(m);
            if (!c) return;
            const g = new Float32Array(c.length);
            for (let i = 0; i < c.length; i += 4) {
                g[i] = Math.pow(c[i], 1 / 2.2); g[i + 1] = Math.pow(c[i + 1], 1 / 2.2); g[i + 2] = Math.pow(c[i + 2], 1 / 2.2); g[i + 3] = 1;
            }
            const montagne = /^Montagne/.test(m.name);
            m.setVerticesData(BABYLON.VertexBuffer.ColorKind, g, montagne, 4);
            if (montagne) this._coloriMontagne = g.slice();
        });
    }

    _assegnaMateriale(m) {
        // materiale per suffisso del nome
        const nome = m.name.replace(/_primitive\d+$/, '');
        if (/_LucineA$/.test(nome)) m.material = this.matLucineA;
        else if (/_LucineB$/.test(nome)) m.material = this.matLucineB;
        else if (/_Luce$/.test(nome)) m.material = this.matLuce;
        else m.material = this.matOpaco;
    }

    _istanze() {
        // matrici ordinate per rango crescente: la densita' sceglie quante disegnarne
        const V = BABYLON.Vector3, Q = BABYLON.Quaternion, M = BABYLON.Matrix;
        for (const [nome, g] of Object.entries(this.gruppi)) {
            const lista = (this.dati.istanze[nome] || []).slice().sort((a, b) => a[5] - b[5]);
            g.istanze = lista;
            g.ranghi = lista.map(e => e[5]);
            g.matrici = new Float32Array(Math.max(1, lista.length) * 16);
            const m = new M();
            lista.forEach((e, i) => {
                M.ComposeToRef(new V(e[4], e[4], e[4]), Q.RotationYawPitchRoll(e[3], 0, 0), new V(e[0], e[1], e[2]), m);
                m.copyToArray(g.matrici, i * 16);
            });
            g.originali = g.matrici.slice();
            g.mesh.forEach(mesh => {
                if (!lista.length) { mesh.setEnabled(false); return; }
                mesh.thinInstanceSetBuffer('matrix', g.matrici, 16, false);
                mesh.thinInstanceRefreshBoundingInfo(false);
                mesh.doNotSyncBoundingInfo = true;
            });
        }
    }

    _pozze() {
        // aloni caldi sulla neve davanti a finestre e lampioni (additivi, solo con poca luce)
        const sc = this.scena, p = this.dati.pozzeLuce || [];
        const tex = new BABYLON.DynamicTexture('PozzaLuce', 128, sc, true);
        const c = tex.getContext(), g = c.createRadialGradient(64, 64, 2, 64, 64, 64);
        g.addColorStop(0, 'rgba(255,176,96,0.62)'); g.addColorStop(0.4, 'rgba(255,150,72,0.24)'); g.addColorStop(1, 'rgba(255,130,50,0)');
        c.fillStyle = g; c.fillRect(0, 0, 128, 128); tex.hasAlpha = true; tex.update();
        const piano = BABYLON.MeshBuilder.CreateGround('PozzeLuce', { width: 2, height: 2 }, sc);
        const mat = new BABYLON.StandardMaterial('PozzeLuce', sc);
        mat.diffuseColor = BABYLON.Color3.Black(); mat.specularColor = BABYLON.Color3.Black();
        mat.emissiveTexture = tex; mat.opacityTexture = tex; mat.disableLighting = true;
        mat.alphaMode = BABYLON.Engine.ALPHA_ADD; mat.zOffset = -3; mat.fogEnabled = true;
        piano.material = mat; piano.isPickable = false;
        const buf = new Float32Array(Math.max(1, p.length) * 16), m = new BABYLON.Matrix();
        p.forEach((e, i) => {
            BABYLON.Matrix.ComposeToRef(new BABYLON.Vector3(e[3], 1, e[3]), BABYLON.Quaternion.Identity(), new BABYLON.Vector3(e[0], e[1] + 0.06, e[2]), m);
            m.copyToArray(buf, i * 16);
        });
        if (p.length) { piano.thinInstanceSetBuffer('matrix', buf, 16, true); piano.thinInstanceRefreshBoundingInfo(false); }
        else piano.setEnabled(false);
        this.pozze = piano;
        this.matPozze = mat;
    }

    _cielo() {
        // cupola dipinta (sfumatura, stelle) che segue la camera, luna con alone
        const sc = this.scena, R = this.o.raggioCielo;
        const cupola = BABYLON.MeshBuilder.CreateSphere('CieloNatale', { diameter: 2 * R, segments: 24, sideOrientation: BABYLON.Mesh.BACKSIDE }, sc);
        const mat = new BABYLON.StandardMaterial('CieloNatale', sc);
        mat.disableLighting = true; mat.fogEnabled = false; mat.backFaceCulling = true;
        mat.diffuseColor = BABYLON.Color3.Black(); mat.specularColor = BABYLON.Color3.Black();
        cupola.material = mat; cupola.infiniteDistance = true; cupola.isPickable = false;
        cupola.renderingGroupId = 0;
        this.cupola = cupola; this.matCielo = mat;
        this._texCielo = new BABYLON.DynamicTexture('CieloDipinto', { width: 2048, height: 1024 }, sc, true);
        this._texCielo.wrapU = BABYLON.Texture.WRAP_ADDRESSMODE;
        mat.emissiveTexture = this._texCielo;
        const disco = new BABYLON.DynamicTexture('Luna', 256, sc, true);
        const c = disco.getContext();
        const alone = c.createRadialGradient(128, 128, 20, 128, 128, 128);
        alone.addColorStop(0, 'rgba(235,240,255,0.55)'); alone.addColorStop(0.35, 'rgba(170,190,255,0.18)'); alone.addColorStop(1, 'rgba(120,150,255,0)');
        c.fillStyle = alone; c.fillRect(0, 0, 256, 256);
        const pieno = c.createRadialGradient(118, 118, 4, 128, 128, 36);
        pieno.addColorStop(0, '#ffffff'); pieno.addColorStop(1, '#dfe6f7');
        c.fillStyle = pieno; c.beginPath(); c.arc(128, 128, 36, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(160,172,200,0.35)';
        [[116, 120, 8], [140, 136, 6], [132, 110, 5], [120, 144, 4]].forEach(([x, y, r]) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); });
        disco.hasAlpha = true; disco.update();
        const luna = BABYLON.MeshBuilder.CreatePlane('LunaNatale', { size: 1 }, sc);
        const ml = new BABYLON.StandardMaterial('LunaNatale', sc);
        ml.disableLighting = true; ml.fogEnabled = false; ml.emissiveTexture = disco; ml.opacityTexture = disco;
        ml.diffuseColor = BABYLON.Color3.Black(); ml.specularColor = BABYLON.Color3.Black();
        luna.material = ml; luna.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL; luna.isPickable = false;
        this.luna = luna;
    }

    _dipingiCielo(a) {
        // sfumatura dall'orizzonte allo zenit, stelle con qualche bagliore a croce
        const t = this._texCielo, c = t.getContext(), W = 2048, H = 1024;
        const g = c.createLinearGradient(0, 0, 0, H / 2);
        g.addColorStop(0, a.zenit); g.addColorStop(1, a.orizzonte);
        c.fillStyle = g; c.fillRect(0, 0, W, H / 2);
        c.fillStyle = a.orizzonte; c.fillRect(0, H / 2, W, H / 2);
        if (a.stelle) {
            let seme = 7;
            const caso = () => { seme = (seme * 16807) % 2147483647; return (seme - 1) / 2147483646; };
            for (let i = 0; i < 1400; i++) {
                const x = caso() * W, v = Math.pow(caso(), 1.6) * 0.47, y = v * H;
                const r = caso() < 0.04 ? 1.8 : (caso() < 0.3 ? 1.1 : 0.6);
                const lum = 0.45 + 0.55 * caso() * (1 - v * 1.4);
                c.fillStyle = `rgba(255,255,${200 + Math.round(55 * caso())},${lum.toFixed(2)})`;
                c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
                if (r > 1.5) {
                    c.strokeStyle = `rgba(220,230,255,${(lum * 0.5).toFixed(2)})`; c.lineWidth = 0.7;
                    c.beginPath(); c.moveTo(x - 7, y); c.lineTo(x + 7, y); c.moveTo(x, y - 7); c.lineTo(x, y + 7); c.stroke();
                }
            }
        }
        t.update(false);
    }

    _fumo() {
        // fumo dei camini: un solo sistema di particelle che nasce a turno da ogni comignolo
        const sc = this.scena, camini = (this.dati.camini || []).map(p => new BABYLON.Vector3(p[0], p[1], p[2]));
        this.camini = camini;
        if (!camini.length) return;
        const ps = new BABYLON.ParticleSystem('FumoCamini', 110 * camini.length, sc);
        const tex = new BABYLON.DynamicTexture('Sbuffo', 64, sc, false);
        const c = tex.getContext(), g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
        g.addColorStop(0, 'rgba(255,255,255,0.75)'); g.addColorStop(0.6, 'rgba(255,255,255,0.25)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = g; c.fillRect(0, 0, 64, 64); tex.hasAlpha = true; tex.update();
        ps.particleTexture = tex;
        ps.emitter = camini[0].clone();
        ps.startPositionFunction = (matrice, posizione) => {
            const p = camini[(Math.random() * camini.length) | 0];
            posizione.set(p.x + (Math.random() - 0.5) * 0.25, p.y, p.z + (Math.random() - 0.5) * 0.25);
        };
        ps.direction1 = new BABYLON.Vector3(-0.15, 1, -0.15); ps.direction2 = new BABYLON.Vector3(0.15, 1.4, 0.15);
        ps.minEmitPower = 0.9; ps.maxEmitPower = 1.5;
        ps.minLifeTime = 7; ps.maxLifeTime = 11;
        ps.addSizeGradient(0, 0.7, 0.9); ps.addSizeGradient(0.3, 2.2, 2.8); ps.addSizeGradient(1, 5.5, 7);
        ps.minAngularSpeed = -0.3; ps.maxAngularSpeed = 0.3;
        ps.gravity = new BABYLON.Vector3(0.35, 0.05, 0.1);
        ps.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
        ps.emitRate = 7 * camini.length;
        this._coloreFumo(ps, [0.6, 0.63, 0.72]);
        ps.preWarmCycles = 120; ps.preWarmStepOffset = 5;
        ps.start();
        this.fumo = ps;
        this._emissioneFumo = ps.emitRate;
    }

    _coloreFumo(ps, c) {
        // sfumature del fumo: nasce denso e chiaro, si allarga e svanisce
        (ps.getColorGradients() || []).slice().forEach(g => ps.removeColorGradient(g.gradient));
        ps.addColorGradient(0, new BABYLON.Color4(c[0], c[1], c[2], 0));
        ps.addColorGradient(0.05, new BABYLON.Color4(c[0], c[1], c[2], 0.62));
        ps.addColorGradient(0.4, new BABYLON.Color4(c[0], c[1], c[2], 0.38));
        ps.addColorGradient(1, new BABYLON.Color4(c[0] * 0.95, c[1] * 0.95, c[2] * 0.95, 0));
    }

    impostaVento(v) {
        // il vento piega i pennacchi di fumo (vettore in m/s)
        if (!this.fumo) return;
        this.fumo.gravity.set(v.x * 0.32, 0.06, v.z * 0.32);
    }

    get intensitaBagliore() {
        // bagliore piu' forte quando c'e' poca luce
        return this._a ? this._a.bagliore : 0.75;
    }

    impostaDensita(f) {
        // quante istanze per prototipo: quelle con rango minore restano sempre (case, alberi di Natale, pali)
        this.densita = Math.max(0, Math.min(1, f));
        for (const g of Object.values(this.gruppi)) {
            if (!g.istanze || !g.istanze.length) continue;
            let n = 0;
            while (n < g.ranghi.length && g.ranghi[n] < this.densita + 1e-6) n++;
            g.mesh.forEach(m => { m.thinInstanceCount = n; });
        }
    }

    impostaFumo(scala) {
        // intensita' del fumo dei camini (0 lo ferma)
        if (!this.fumo) return;
        this.fumo.emitRate = this._emissioneFumo * scala;
        if (scala <= 0) this.fumo.stop(); else if (!this.fumo.isStarted()) this.fumo.start();
    }

    applicaQualita(v) {
        // collegamento con QualitaGrafica
        if (v.paesaggio !== undefined) this.impostaDensita(v.paesaggio);
        if (v.particelle !== undefined) this.impostaFumo(this.o.fumoCamini ? Math.min(1, v.particelle * 1.4) : 0);
        this._densitaNebbia = -1;
    }

    impostaAtmosfera(nome) {
        // giorno, tramonto o notte: luci di scena, nebbia, cielo, intensita' delle luci decorative
        const a = PaesaggioNatale.ATMOSFERE[nome] || PaesaggioNatale.ATMOSFERE.notte;
        const sc = this.scena, C3 = BABYLON.Color3;
        this.atmosfera = nome in PaesaggioNatale.ATMOSFERE ? nome : 'notte';
        this._a = a;
        sc.clearColor = new BABYLON.Color4(a.sfondo[0], a.sfondo[1], a.sfondo[2], 1);
        sc.fogColor = new C3(...a.nebbia);
        if (this.o.cielo) {
            this.o.cielo.intensity = a.cielo.intensita;
            this.o.cielo.diffuse = new C3(...a.cielo.colore);
            this.o.cielo.groundColor = new C3(...a.cielo.terra);
        }
        if (this.o.sole) {
            this.o.sole.direction = new BABYLON.Vector3(...a.sole.direzione).normalize();
            this.o.sole.intensity = a.sole.intensita;
            this.o.sole.diffuse = new C3(...a.sole.colore);
            this.o.sole.specular = new C3(...a.sole.colore).scale(0.6);
        }
        this._dipingiCielo(a);
        this.luna.setEnabled(!!a.luna);
        this.pozze.setEnabled(a.pozze > 0 && this.pozze.thinInstanceCount !== 0);
        this.matPozze.alpha = a.pozze;
        this._luci = a.luci; this._lucine = a.lucine;
        this.matLuce.emissiveIntensity = a.luci;
        if (this.fumo) this._coloreFumo(this.fumo, a.fumo);
        const strato = sc.effectLayers && sc.effectLayers.find(s => s.name === 'BaglioreNoel');
        if (strato) strato.intensity = a.bagliore;
        this._densitaNebbia = -1;
        if (this.meteo) this.meteo.riapplica();
    }

    _tingiMontagne() {
        // foschia dipinta sulle montagne: piu' fitta in basso e con la nebbia di scena piu' densa
        const sc = this.scena, m = this.montagne;
        if (!m) return;
        const d = sc.fogMode === BABYLON.Scene.FOGMODE_NONE ? 0 : sc.fogDensity;
        const nebbiaLontana = 1 - Math.exp(-Math.pow(d * 380, 2));
        const pos = this._posMontagne;
        const base = this._coloriMontagne, out = new Float32Array(base.length);
        const fc = sc.fogColor, k0 = Math.max(0.12, nebbiaLontana);
        for (let i = 0, v = 0; i < base.length; i += 4, v += 3) {
            const y = pos[v + 1];
            const h = Math.max(0.3, 1 - (y - 5) / 170);
            const f = Math.min(1, k0 * (h + (1 - h) * k0 * k0));
            out[i] = base[i] * (1 - f) + fc.r * f;
            out[i + 1] = base[i + 1] * (1 - f) + fc.g * f;
            out[i + 2] = base[i + 2] * (1 - f) + fc.b * f;
            out[i + 3] = 1;
        }
        m.updateVerticesData(BABYLON.VertexBuffer.ColorKind, out);
        this._densitaNebbia = d;
        this._coloreNebbia = fc.clone();
    }

    _aggiorna() {
        // cielo e luna seguono la camera, lucine intermittenti, distanza di vista per le montagne
        const sc = this.scena, cam = sc.activeCamera;
        const dt = sc.getEngine().getDeltaTime() / 1000 * (sc.scalaTempo === undefined ? 1 : sc.scalaTempo);
        this._tempo += dt;
        if (cam) {
            const minimo = this.o.raggioCielo * 1.15;
            if (cam.maxZ < minimo) cam.maxZ = minimo;
            if (this.luna.isEnabled()) {
                const dir = this.o.sole ? this.o.sole.direction.scale(-1).normalize() : new BABYLON.Vector3(0.5, 0.6, 0.6).normalize();
                this.luna.position.copyFrom(cam.globalPosition || cam.position).addInPlace(dir.scale(this.o.raggioCielo * 0.8));
                this.luna.scaling.setAll(this.o.raggioCielo * 0.11);
            }
        }
        const t = this._tempo, l = this._lucine;
        const a = l * (0.62 + 0.38 * Math.max(0, Math.sin(t * 2.3)));
        const b = l * (0.62 + 0.38 * Math.max(0, Math.sin(t * 2.3 + Math.PI)));
        this.matLucineA.emissiveIntensity = a;
        this.matLucineB.emissiveIntensity = b;
        if (this.montagne && (sc.fogDensity !== this._densitaNebbia || !this._coloreNebbia || !this._coloreNebbia.equals(sc.fogColor))) this._tingiMontagne();
    }

    liberaVisuali(postazioni, pista) {
        // nasconde gli oggetti alti che coprirebbero la slitta alle telecamere TV
        const ing = PaesaggioNatale.INGOMBRI, L = pista.lunghezza, linea = pista.linea, passo = pista.passo || 2;
        const tolti = {};
        const segmenti = [];
        postazioni.forEach(p => {
            let s0 = p.sInizio, s1 = p.sFine;
            if (s1 < s0) s1 += L;
            for (let s = s0 - 6; s <= s1 + 12; s += 4) {
                const i = Math.floor((((s % L) + L) % L) / passo) % linea.length;
                const q = linea[i];
                segmenti.push([p.posizione.x, p.posizione.y, p.posizione.z, q.x, q.y + 0.9, q.z]);
            }
        });
        for (const [nome, g] of Object.entries(this.gruppi)) {
            const dim = ing[nome];
            if (!dim || !g.istanze) continue;
            let cambiato = false;
            g.istanze.forEach((e, idx) => {
                const r = dim[0] * e[4], h = dim[1] * e[4];
                for (const sg of segmenti) {
                    const dx = sg[3] - sg[0], dz = sg[5] - sg[2], l2 = dx * dx + dz * dz;
                    if (l2 < 1) continue;
                    let u = ((e[0] - sg[0]) * dx + (e[2] - sg[2]) * dz) / l2;
                    if (u < 0.02 || u > 0.98) continue;
                    const cx = sg[0] + dx * u, cz = sg[2] + dz * u;
                    if ((cx - e[0]) ** 2 + (cz - e[2]) ** 2 > r * r) continue;
                    const quota = sg[1] + (sg[4] - sg[1]) * u;
                    if (quota > e[1] + h) continue;
                    for (let k = 0; k < 16; k++) g.matrici[idx * 16 + k] = 0;
                    g.matrici[idx * 16 + 15] = 1;
                    tolti[nome] = (tolti[nome] || 0) + 1;
                    cambiato = true;
                    break;
                }
            });
            if (cambiato) g.mesh.forEach(m => m.thinInstanceBufferUpdated('matrix'));
        }
        return tolti;
    }

    statistiche() {
        // istanze disegnate e triangoli stimati
        let istanze = 0, triangoli = 0;
        for (const g of Object.values(this.gruppi)) {
            g.mesh.forEach(m => {
                if (!m.isEnabled()) return;
                const n = m.thinInstanceCount || 0;
                triangoli += n * m.getTotalIndices() / 3;
            });
            istanze += g.mesh.length ? (g.mesh[0].thinInstanceCount || 0) : 0;
        }
        this.statiche.forEach(m => { if (m.isEnabled()) triangoli += m.getTotalIndices() / 3; });
        return { istanze, triangoli: Math.round(triangoli) };
    }

    distruggi() {
        // rimozione completa
        this.scena.onBeforeRenderObservable.remove(this._osservatore);
        if (this.fumo) this.fumo.dispose();
        [...this.mesh, this.pozze, this.cupola, this.luna].forEach(m => m && m.dispose());
    }
}
