import { parseDeckList } from './deck-list.parser';

/**
 * DECKS-META §3.2/§4 (Fase 1) — parser del formato de exportación Limitless / TCG Live.
 * El parser NO empareja (eso es el matcher): sólo extrae {qty, name, setCode, number, group} del
 * texto crudo, deriva `group` de la sección activa, ignora encabezados/pie/blancos, y marca las
 * energías básicas SIN set/número. Casos que fijan el contrato del parser.
 */
describe('parseDeckList (DECKS-META §3.2) — parser Limitless / TCG Live', () => {
  it('línea de carta estándar "4 Dragapult ex TWM 130" ⇒ {qty,name,setCode,number}', () => {
    const { lines } = parseDeckList('4 Dragapult ex TWM 130');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      quantity: 4,
      name: 'Dragapult ex',
      setCode: 'TWM',
      number: '130',
      isBasicEnergy: false,
    });
  });

  it('nombre con varias palabras y ex "3 Iron Hands ex PAR 70"', () => {
    const { lines } = parseDeckList('3 Iron Hands ex PAR 70');
    expect(lines[0]).toMatchObject({ quantity: 3, name: 'Iron Hands ex', setCode: 'PAR', number: '70' });
  });

  it('número con prefijo alfabético "1 Radiant Greninja TG12" (subset TG)', () => {
    const { lines } = parseDeckList('1 Radiant Greninja ASR TG12');
    expect(lines[0]).toMatchObject({ setCode: 'ASR', number: 'TG12', name: 'Radiant Greninja' });
  });

  it('deriva group de la sección activa (Pokémon / Trainer / Energy)', () => {
    const text = [
      'Pokémon: 2',
      '4 Dragapult ex TWM 130',
      '2 Budew PRE 4',
      'Trainer: 1',
      "4 Professor's Research SVI 189",
      'Energy: 1',
      '3 Reversal Energy PAL 192',
    ].join('\n');
    const { lines } = parseDeckList(text);
    expect(lines.map((l) => l.group)).toEqual(['pokemon', 'pokemon', 'trainer', 'energy']);
    expect(lines).toHaveLength(4);
  });

  it('ignora encabezados de sección, líneas en blanco y el pie "Total Cards: 60"', () => {
    const text = ['Pokémon: 1', '', '4 Dragapult ex TWM 130', '', 'Total Cards: 60', ''].join('\n');
    const { lines } = parseDeckList(text);
    expect(lines).toHaveLength(1);
    expect(lines[0].name).toBe('Dragapult ex');
  });

  it('energía BÁSICA sin set/número "8 Basic Fire Energy" ⇒ group energy, isBasicEnergy=true, sin set/número', () => {
    const { lines } = parseDeckList('Energy: 1\n8 Basic Fire Energy');
    expect(lines[0]).toMatchObject({
      quantity: 8,
      group: 'energy',
      isBasicEnergy: true,
      setCode: null,
      number: null,
    });
    expect(lines[0].name).toContain('Fire Energy');
  });

  it('energía básica sin la palabra "Basic" "6 Fire Energy" también se detecta como básica', () => {
    const { lines } = parseDeckList('6 Fire Energy');
    expect(lines[0]).toMatchObject({ quantity: 6, isBasicEnergy: true, setCode: null, number: null });
  });

  it('energía ESPECIAL con set+número "3 Reversal Energy PAL 192" NO es básica (tiene identidad)', () => {
    const { lines } = parseDeckList('3 Reversal Energy PAL 192');
    expect(lines[0]).toMatchObject({ isBasicEnergy: false, setCode: 'PAL', number: '192' });
  });

  it('texto vacío ⇒ 0 líneas', () => {
    expect(parseDeckList('').lines).toHaveLength(0);
    expect(parseDeckList('   \n  \n').lines).toHaveLength(0);
  });

  it('texto sin ninguna línea de carta válida ⇒ 0 líneas (el caller decide 422)', () => {
    expect(parseDeckList('hello world\nlorem ipsum\nTotal Cards: 60').lines).toHaveLength(0);
  });

  it('tolera espacios extra e indentación', () => {
    const { lines } = parseDeckList('   4    Dragapult ex   TWM   130   ');
    expect(lines[0]).toMatchObject({ quantity: 4, name: 'Dragapult ex', setCode: 'TWM', number: '130' });
  });

  it('sin encabezados de sección: default group pokemon para cartas con set+número', () => {
    const { lines } = parseDeckList('4 Dragapult ex TWM 130');
    expect(lines[0].group).toBe('pokemon');
  });
});

describe('parseDeckList · §PEGAR-LISTA 4.1 (código de set) y 4.3 (líneas no leídas)', () => {
  it.each([
    ['1 Mew ex 30C 66', '30C', '66'],
    ['2 Carta N1 5', 'N1', '5'],
    ['2 Carta N3 5', 'N3', '5'],
    ['2 Carta G2 7', 'G2', '7'],
    ['1 Pikachu PR-SV 1', 'PR-SV', '1'],
  ])('criterio 2: "%s" ⇒ código %s', (text, setCode, number) => {
    const { lines, skipped } = parseDeckList(text);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ setCode, number });
    expect(skipped).toEqual([]);
  });

  it.each(['1 Carta 30 66', '1 Carta ABCDEF 66', '1 Carta ABCDE-SV 66', '1 Carta PR- 66', '1 Carta A 66'])(
    'código fuera de regla: "%s" no es carta y se reporta',
    (text) => {
      const { lines, skipped } = parseDeckList(text);
      expect(lines).toEqual([]);
      expect(skipped).toEqual([{ line: 1, text }]);
    },
  );

  it('criterio 5: solo se reportan las líneas que no dieron carta, con su número desde 1', () => {
    const text = [
      'Pokémon: 3',
      '1 Mew ex 30C 66',
      'Mew ex 30C 66',
      '4x Ultra Ball SVI 196',
      'Energy Switch SVI 173',
      '8 Basic Fire Energy',
      'Total Cards: 60',
    ].join('\n');
    const { lines, skipped } = parseDeckList(text);
    expect(lines).toHaveLength(2);
    expect(skipped).toEqual([
      { line: 3, text: 'Mew ex 30C 66' },
      { line: 4, text: '4x Ultra Ball SVI 196' },
      { line: 5, text: 'Energy Switch SVI 173' },
    ]);
  });

  it.each([
    'Pokemon',
    'POKÉMON (12)',
    '## Pokémon: 12',
    'Trainer Cards - 20',
    'Trainers',
    'Entrenadores: 3',
    'Energy Cards (8)',
    'Energía: 8',
    'Energias',
    'Total: 60',
    'Total Cards 60',
    'Total de cartas: 60',
    'Cartas totales - 60',
    '****** Pokémon Trading Card Game Deck List ******',
    '   ',
  ])('encabezado o pie "%s" no se reporta', (text) => {
    expect(parseDeckList(text).skipped).toEqual([]);
  });

  it.each(['Pokémon Catcher', 'Trainer: abc', 'Total Cards:', '** corto **', '*****', 'Energy: 8 x'])(
    '"%s" no es encabezado ni pie (línea entera) ⇒ se reporta',
    (text) => {
      expect(parseDeckList(text).skipped).toEqual([{ line: 1, text }]);
    },
  );

  it('cuenta las líneas vacías (CRLF) y recorta `text` a 120 caracteres (119 + …)', () => {
    const { skipped } = parseDeckList(`\r\n\r\n  ${'a'.repeat(300)}  \r\n${'b'.repeat(120)}`);
    expect(skipped).toEqual([
      { line: 3, text: `${'a'.repeat(119)}…` },
      { line: 4, text: 'b'.repeat(120) },
    ]);
  });
});

/** El cuerpo de `paste` admite 20 000 caracteres: ninguna regex puede retroceder en cuadrático o peor. */
describe('parseDeckList · entradas hostiles de 20 000 caracteres', () => {
  const pad = (head: string, fill: string, tail: string) =>
    head + fill.repeat(Math.ceil(20_000 / fill.length)).slice(0, 20_000 - head.length - tail.length) + tail;

  it.each([
    ['carta: espacios sin código', pad('1 a', ' ', 'x!')],
    ['energía: espacios', pad('1', ' ', 'x!')],
    ['carta: palabras cortas', pad('1 ', 'ab ', '!')],
    ['carta: código gigante', pad('1 a ', '1', ' !')],
    ['encabezado: espacios', pad('Pokemon', ' ', 'x')],
    ['encabezado: almohadillas y espacios', pad('##', ' ', 'x')],
    ['pie: espacios', pad('Total', ' ', 'x')],
    ['asteriscos', pad('', '*', 'x')],
    ['asteriscos alternos', pad('***', 'a*', 'x')],
  ])('%s ⇒ menos de 100 ms', (_name, text) => {
    expect(text).toHaveLength(20_000);
    const t0 = process.hrtime.bigint();
    parseDeckList(text);
    expect(Number(process.hrtime.bigint() - t0) / 1e6).toBeLessThan(100);
  });
});
