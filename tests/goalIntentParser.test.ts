import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseGoalIntent } from '../src/services/goalIntentParser.ts';

describe('Goal Intent Parser - Wykrywanie celów i sprawdzianów w czacie', () => {
  const fixedBaseDate = new Date('2026-10-20T12:00:00.000Z');

  it('1. Rozpoznaje "za 3 dni mam sprawdzian z chemii z reakcji redoks"', () => {
    const res = parseGoalIntent('Hej, za 3 dni mam sprawdzian z chemii z reakcji redoks, pomożesz mi?', fixedBaseDate);
    assert.ok(res, 'Powinien wykryć zamiar celu');
    assert.equal(res.subject, 'Chemia');
    assert.equal(res.category, 'Egzamin / Sprawdzian');
    assert.equal(res.targetDate, '2026-10-23');
    assert.ok(res.title.includes('Sprawdzian'));
    assert.ok(res.title.includes('Chemia') || res.title.includes('reakcji'));
  });

  it('2. Rozpoznaje "za 2 tygodnie mam kartkówkę z matematyki z ułamków"', () => {
    const res = parseGoalIntent('za 2 tygodnie mam kartkowke z matematyki z ulamkow', fixedBaseDate);
    assert.ok(res);
    assert.equal(res.subject, 'Matematyka');
    assert.equal(res.category, 'Kartkówka');
    assert.equal(res.targetDate, '2026-11-03');
    assert.ok(res.title.includes('Kartkówka'));
  });

  it('3. Rozpoznaje "chcę się nauczyć Pythona w przeciągu 5 dni"', () => {
    const res = parseGoalIntent('chce sie nauczyc Pythona w przeciagu 5 dni', fixedBaseDate);
    assert.ok(res);
    assert.equal(res.subject, 'Informatyka');
    assert.equal(res.category, 'Nauka własna / Projekt');
    assert.equal(res.targetDate, '2026-10-25');
    assert.ok(res.title.includes('Python'));
  });

  it('4. Rozpoznaje "za 4h mam kartkówkę z fizyki"', () => {
    const res = parseGoalIntent('za 4h mam kartkówkę z fizyki', fixedBaseDate);
    assert.ok(res);
    assert.equal(res.subject, 'Fizyka');
    assert.equal(res.category, 'Kartkówka');
    assert.ok(res.targetDateLabel.includes('4h'));
  });

  it('5. Rozpoznaje "muszę opanować historię do końca tygodnia"', () => {
    const res = parseGoalIntent('muszę opanować historię do końca tygodnia', fixedBaseDate);
    assert.ok(res);
    assert.equal(res.subject, 'Historia');
    assert.ok(res.targetDateLabel.includes('końca tygodnia'));
  });

  it('6. Rozpoznaje "w piątek mam kolokwium z biologii"', () => {
    const res = parseGoalIntent('w piątek mam kolokwium z biologii', fixedBaseDate);
    assert.ok(res);
    assert.equal(res.subject, 'Biologia');
    assert.equal(res.category, 'Zaliczenie / Kolokwium');
    assert.equal(res.targetDate, '2026-10-23'); // 2026-10-20 to wtorek, piątek to 2026-10-23
  });

  it('7. Ignoruje zwykłe pytania edukacyjne bez deklaracji terminu/celu', () => {
    const res1 = parseGoalIntent('Wyjaśnij mi twierdzenie Pitagorasa');
    assert.equal(res1, null);

    const res2 = parseGoalIntent('Jak obliczyć deltę w równaniu kwadratowym?');
    assert.equal(res2, null);

    const res3 = parseGoalIntent('Czym różni się mitoza od mejozy?');
    assert.equal(res3, null);
  });

  it('8. Rozpoznaje "mam maturę z polskiego za 2 miesiące"', () => {
    const res = parseGoalIntent('mam maturę z polskiego za 2 miesiące', fixedBaseDate);
    assert.ok(res);
    assert.equal(res.subject, 'Język polski');
    assert.ok(res.title.includes('Matura'));
  });

  it('9. Rozpoznaje "chcę to ogarnąć do jutra"', () => {
    const res = parseGoalIntent('muszę to opanować do jutra z geografii', fixedBaseDate);
    assert.ok(res);
    assert.equal(res.subject, 'Geografia');
    assert.ok(res.targetDateLabel.includes('Do jutra'));
  });
});
