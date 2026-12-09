// Lógica de combate del modo nave (A2, decisiones 22, 36 y 39). Sin gráficos ni DOM. Las cuentas las hace
// MI kernel Rust: `health` (vida 0..1 con daño y regeneración en segundos) y `spring_pos/spring_vel`
// (retroceso de la parte golpeada: salta, rebota y se calma).
//   - Cada impacto quita COMBAT.damage. Se regenera despacio mientras suena la música y más rápido en silencio.
//   - A 0, FURIA durante COMBAT.furySeconds: no recibe daño, la vida se queda en 0 y la furia (0..1) se apaga
//     suave en su último segundo. Después la vida vuelve llena: es eterna, nunca "muere".
//
//   - Cada impacto da un golpe de rojo (hitFlash 1 → 0 en 0,3 s); al llegar a 0, `exploded` vale true en ese
//     único frame: main.js lanza la mega explosión (decisión 57).
//
// createCombat(kernel) → { hit(part), update({ delta, active }) → { health, fury, furies, hitFlash, exploded, recoil }, reset() }
import { HIT_PARTS } from './firing.js';

/** Valores Designed del combate. Con ~2 onsets/s, de llena a 0 tarda unos 8–9 s. */
export const COMBAT = Object.freeze({
  damage: 0.06,
  regenPlaying: 0.02, // por segundo, con la música sonando
  regenSilent: 0.12, // por segundo, en pausa, en silencio o fuera de la nave
  furySeconds: 4,
  furyFade: 1, // segundos finales en los que la furia se apaga
});
/** Retroceso (Designed): muelle de 3 Hz poco amortiguado (0,3: rebota) y empujón de 14 unidades/s. */
const RECOIL = { hz: 3, damping: 0.3, impulse: 14 };
/** Golpe de rojo en cada impacto (Designed): dura 0,3 s. */
const HIT_FLASH_S = 0.3;

export function createCombat(kernel) {
  let health = 1;
  let pendingDamage = 0;
  let furyTimer = 0;
  let furies = 0;
  let hitFlashTimer = 0;
  const recoil = Object.fromEntries(HIT_PARTS.map((part) => [part, { pos: 0, vel: 0 }]));

  const furyLevel = () => (furyTimer <= 0 ? 0 : Math.min(1, furyTimer / COMBAT.furyFade));

  return {
    /** Un impacto del láser en `part`. En furia la parte retrocede igual, pero no quita vida. */
    hit(part) {
      const spring = recoil[part];
      if (!spring) return;
      spring.vel += RECOIL.impulse;
      hitFlashTimer = HIT_FLASH_S;
      if (furyTimer <= 0) pendingDamage += COMBAT.damage;
    },
    /** active: modo nave con la música sonando (la regeneración es más lenta). */
    update({ delta, active }) {
      const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0;
      const hitFlash = hitFlashTimer / HIT_FLASH_S;
      hitFlashTimer = Math.max(0, hitFlashTimer - dt);
      let exploded = false;
      if (furyTimer > 0) {
        furyTimer = Math.max(0, furyTimer - dt);
        if (furyTimer === 0) health = 1; // fin de la furia: vuelve con la vida llena
      } else {
        health = kernel.health(health, pendingDamage, dt, active ? COMBAT.regenPlaying : COMBAT.regenSilent);
        if (health <= 0) { health = 0; furyTimer = COMBAT.furySeconds; furies++; exploded = true; }
      }
      pendingDamage = 0;
      const out = {};
      for (const [part, spring] of Object.entries(recoil)) {
        if (dt > 0) {
          const pos = kernel.spring_pos(spring.pos, spring.vel, 0, dt, RECOIL.hz, RECOIL.damping);
          spring.vel = kernel.spring_vel(spring.pos, spring.vel, 0, dt, RECOIL.hz, RECOIL.damping);
          spring.pos = pos;
        }
        out[part] = Math.min(1, Math.max(-1, spring.pos));
      }
      return { health, fury: furyLevel(), furies, hitFlash, exploded, recoil: out };
    },
    /** Seek, reinicio (R) o salir de la nave: todo como al principio. */
    reset() {
      health = 1;
      pendingDamage = 0;
      furyTimer = 0;
      hitFlashTimer = 0;
      for (const spring of Object.values(recoil)) { spring.pos = 0; spring.vel = 0; }
    },
  };
}
