/*
 * Progettato e redatto da Lomazzi Federico 12/2026
 * Licenza PolyForm Noncommercial 1.0.0: vedi il file LICENSE
 *
 * PilotaBerny.js v1.0 - pilota "Berny" (cucciolone di San Bernardo) con occhialoni e sciarpa verde
 * stessi movimenti di Lady, ma in curva si sbilancia verso l'interno per controbilanciare
 */

class PilotaBerny extends PilotaLady {

    constructor(scena, slitta, radiceGltf, opzioni = {}) {
        // impostazioni del cucciolone: piega piu' marcata, testa che asseconda il corpo, orecchie pesanti
        super(scena, slitta, radiceGltf, Object.assign({
            nomeNodo: 'Berny',
            nome: 'Berny',
            inclinazioneCurva: 0.31,
            compensazioneTesta: 0.28,
            inclinazioneAccelerazione: 0.026,
            pulsazioneMolla: 7.6,
            smorzamentoMolla: 0.38,
            ventoMassimo: 24,
            occhio: [0, 1.0, 0.36]
        }, opzioni));
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = PilotaBerny;
if (typeof window !== 'undefined') window.PilotaBerny = PilotaBerny;
