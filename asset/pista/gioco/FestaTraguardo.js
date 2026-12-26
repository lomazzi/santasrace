/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * FestaTraguardo.js v1.0 - stelline che cadono dal tabellone e campanelle quando il giocatore fa meglio dell'avversario
 */

class FestaTraguardo {

    constructor(opzioni = {}) {
        // contesto: funzione che restituisce il contesto audio gia' sbloccato dal gioco (o null)
        this.o = Object.assign({ contesto: () => null, volume: 0.32, stelleGiro: 26, stelleVittoria: 90 }, opzioni);
        this.strato = document.createElement('div');
        this.strato.className = 'festa';
        this.strato.setAttribute('aria-hidden', 'true');
        document.body.appendChild(this.strato);
        this.attivo = true;
    }

    festeggia(elementi, grande = false) {
        // stelline da ciascun pannello indicato, suono adatto all'occasione
        if (!this.attivo) return;
        const lista = (Array.isArray(elementi) ? elementi : [elementi]).filter(Boolean);
        const visibili = lista.map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
        if (!visibili.length) visibili.push({ left: innerWidth * 0.35, width: innerWidth * 0.3, top: 0, bottom: 10, height: 10 });
        const totale = grande ? this.o.stelleVittoria : this.o.stelleGiro;
        const fermo = matchMedia('(prefers-reduced-motion: reduce)').matches;
        for (let i = 0; i < totale; i++) this._stella(visibili[i % visibili.length], i, grande, fermo);
        lista.forEach(e => {
            e.classList.remove('festa-pannello');
            void e.offsetWidth;
            e.classList.add('festa-pannello');
            setTimeout(() => e.classList.remove('festa-pannello'), 1600);
        });
        this._suona(grande);
    }

    _stella(r, i, grande, fermo) {
        // traiettoria balistica: piccolo salto verso l'alto, deriva laterale, caduta oltre il bordo dello schermo
        const s = document.createElement('i');
        const bianca = Math.random() < 0.28;
        s.className = bianca ? 'scintilla' : 'stella';
        const lato = (bianca ? 12 : 20) + Math.random() * (grande ? 30 : 18);
        const x0 = r.left + Math.random() * r.width, y0 = r.top + r.height * (0.4 + Math.random() * 0.5);
        s.style.cssText = `left:${x0.toFixed(1)}px;top:${y0.toFixed(1)}px;width:${lato.toFixed(1)}px;height:${lato.toFixed(1)}px`;
        this.strato.appendChild(s);
        if (fermo) {
            const a = s.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], { duration: 1400, delay: i * 12 });
            a.onfinish = () => s.remove();
            return;
        }
        const durata = (grande ? 3600 : 2600) + Math.random() * 1600;
        const salto = -(70 + Math.random() * (grande ? 220 : 120));
        const deriva = (Math.random() - 0.5) * (grande ? 620 : 320);
        const ondeggio = 14 + Math.random() * 26, fase = Math.random() * 6.28;
        const caduta = innerHeight - y0 + 80;
        const giri = (Math.random() - 0.5) * 900;
        const fotogrammi = [];
        const passi = 20;
        for (let k = 0; k <= passi; k++) {
            const t = k / passi;
            const y = salto * 4 * t * (1 - t) + caduta * Math.pow(t, 1.7);
            const x = deriva * (1 - Math.pow(1 - t, 2)) + Math.sin(fase + t * 9) * ondeggio * t;
            const scala = t < 0.1 ? 0.3 + t * 7 : 1 - Math.max(0, t - 0.8) * 1.5;
            fotogrammi.push({ transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(giri * t).toFixed(0)}deg) scale(${scala.toFixed(2)})`, opacity: t > 0.9 ? (1 - t) / 0.1 : 1 });
        }
        const a = s.animate(fotogrammi, { duration: durata, delay: i * (grande ? 16 : 14), easing: 'linear', fill: 'backwards' });
        a.onfinish = () => s.remove();
    }

    _suona(grande) {
        // campanelle sintetizzate: arpeggio maggiore e pioggia di tintinnii; per la vittoria un accordo pieno in piu'
        const ctx = this.o.contesto();
        if (!ctx || ctx.state === 'closed') return;
        if (ctx.state !== 'running') { try { ctx.resume(); } catch (e) { } }
        const uscita = ctx.createGain();
        uscita.gain.value = this.o.volume;
        uscita.connect(ctx.destination);
        const t0 = ctx.currentTime + 0.03;
        const nota = n => 440 * Math.pow(2, (n - 69) / 12);
        const arpeggio = grande ? [72, 76, 79, 84, 88, 91, 96] : [79, 83, 86, 91];
        arpeggio.forEach((n, k) => this._campana(ctx, uscita, t0 + k * (grande ? 0.09 : 0.075), nota(n), grande ? 0.5 : 0.42, grande ? 1.8 : 1.3));
        if (grande) {
            const tA = t0 + arpeggio.length * 0.09 + 0.06;
            [60, 64, 67, 72].forEach(n => this._ottone(ctx, uscita, tA, nota(n), 1.6));
            [84, 88, 91, 96].forEach(n => this._campana(ctx, uscita, tA, nota(n), 0.3, 2.4));
        }
        const tintinnii = grande ? 26 : 12;
        for (let k = 0; k < tintinnii; k++) {
            const t = t0 + 0.12 + Math.random() * (grande ? 2.2 : 1.1);
            this._campana(ctx, uscita, t, 2200 + Math.random() * 3200, 0.06 + Math.random() * 0.07, 0.35);
        }
        setTimeout(() => { try { uscita.disconnect(); } catch (e) { } }, (grande ? 5200 : 3200));
    }

    _campana(ctx, uscita, t, f, vol, durata) {
        // parziali inarmoniche smorzate, attacco istantaneo
        [[1, 1], [2.76, 0.42], [5.4, 0.2], [8.93, 0.08]].forEach(([r, a]) => {
            if (f * r > 16000) return;
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'sine';
            o.frequency.value = f * r;
            g.gain.setValueAtTime(0, t);
            g.gain.linearRampToValueAtTime(vol * a, t + 0.004);
            g.gain.exponentialRampToValueAtTime(0.0001, t + durata / (1 + r * 0.35));
            o.connect(g).connect(uscita);
            o.start(t);
            o.stop(t + durata + 0.05);
        });
    }

    _ottone(ctx, uscita, t, f, durata) {
        // nota di ottone morbida: dente di sega filtrato con apertura del filtro
        const o = ctx.createOscillator(), filtro = ctx.createBiquadFilter(), g = ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.value = f;
        filtro.type = 'lowpass';
        filtro.frequency.setValueAtTime(f * 1.5, t);
        filtro.frequency.linearRampToValueAtTime(f * 6, t + 0.12);
        filtro.frequency.exponentialRampToValueAtTime(f * 2, t + durata);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.09, t + 0.06);
        g.gain.setValueAtTime(0.09, t + durata * 0.55);
        g.gain.exponentialRampToValueAtTime(0.0001, t + durata);
        o.connect(filtro).connect(g).connect(uscita);
        o.start(t);
        o.stop(t + durata + 0.05);
    }

    distruggi() {
        // rimozione dello strato
        this.attivo = false;
        this.strato.remove();
    }
}

if (typeof window !== 'undefined') window.FestaTraguardo = FestaTraguardo;
