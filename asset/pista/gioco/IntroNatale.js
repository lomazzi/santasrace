/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * IntroNatale.js v1.0 - apertura cinematografica: bande, titolo che appare con bagliore e scintille, poi svanisce
 */

class IntroNatale {

    constructor(opzioni = {}) {
        // tempi in secondi dall'inizio del volo
        this.o = Object.assign({ immagine: 'titolo_santasrace.webp', contenitore: document.body, entrata: 1.4, uscita: 10.5, scintille: 28 }, opzioni);
        this._timer = [];
        this.el = null;
        this._precarica = new Image();
        this._precarica.src = this.o.immagine;
    }

    _costruisci() {
        // bande nere, titolo con riflesso, scintille
        const el = document.createElement('div');
        el.className = 'intro';
        el.setAttribute('aria-hidden', 'true');
        el.innerHTML = '<div class="banda su"></div><div class="banda giu"></div>' +
            `<div class="titolo"><div class="alone"></div><img alt="" src="${this.o.immagine}"><div class="riflesso" style="--maschera:url('${this.o.immagine}')"></div><div class="scintille"></div></div>`;
        const sc = el.querySelector('.scintille');
        for (let i = 0; i < this.o.scintille; i++) {
            const s = document.createElement('i');
            const a = Math.random() * Math.PI * 2, r = 30 + Math.random() * 30;
            s.style.setProperty('--x', (50 + Math.cos(a) * r).toFixed(1) + '%');
            s.style.setProperty('--y', (45 + Math.sin(a) * r * 0.55).toFixed(1) + '%');
            s.style.setProperty('--r', (0.4 + Math.random() * 1.2).toFixed(2) + 'rem');
            s.style.setProperty('--d', (Math.random() * 1.6).toFixed(2) + 's');
            sc.appendChild(s);
        }
        this.o.contenitore.appendChild(el);
        this.el = el;
        const img = el.querySelector('img');
        this.pronta = img.decode ? img.decode().catch(() => { }) : Promise.resolve();
    }

    avvia(durata, orologio) {
        // sequenza legata al tempo del volo (orologio in secondi, di solito quello della camera), altrimenti al tempo reale
        this.chiudi(true, true);
        this._costruisci();
        const el = this.el, o = this.o, inizio = performance.now();
        const tempo = orologio || (() => (performance.now() - inizio) / 1000);
        const tappe = [
            [0, () => el.classList.add('bande')],
            [o.entrata, () => el.classList.add('entra')],
            [o.entrata + 2.4, () => el.classList.add('brilla')],
            [Math.min(o.uscita, durata - 3), () => el.classList.add('esce')],
            [Math.max(o.uscita + 1, durata - 1.4), () => el.classList.remove('bande')]
        ];
        const passo = () => {
            if (this.el !== el) return;
            const t = tempo();
            if (t === null || t === undefined) { this.chiudi(true); return; }
            while (tappe.length && t >= tappe[0][0]) tappe.shift()[1]();
            this._ciclo = requestAnimationFrame(passo);
        };
        this._ciclo = requestAnimationFrame(passo);
    }

    chiudi(veloce, subito) {
        // dissolvenza rapida (salto del volo) o rimozione immediata
        this._timer.forEach(clearTimeout);
        this._timer = [];
        cancelAnimationFrame(this._ciclo);
        const el = this.el;
        if (!el) return;
        if (subito) { el.remove(); this.el = null; return; }
        el.classList.add('esce', 'veloce');
        el.classList.remove('bande');
        setTimeout(() => { el.remove(); if (this.el === el) this.el = null; }, veloce ? 900 : 2600);
    }
}

if (typeof window !== 'undefined') window.IntroNatale = IntroNatale;
