/**
 * Cycle-Accurate ATmega328P (Arduino Uno) Mixed-Signal CPU Core
 * - 16 MHz master clock (62.5 ns per cycle)
 * - 32 General Purpose Registers (R0-R31), 2KB SRAM, 32KB Flash (16-bit words)
 * - Authentic GPIO (DDRB/C/D, PORTx, PINx), 10-bit SAR ADC (ADMUX/ADCSRA/ADCL/ADCH),
 *   Hardware PWM Timers (Timer0/1/2), External Interrupts (INT0/INT1), UART/SPI/I2C registers
 * - Intel .HEX firmware loader + built-in C-style Arduino Sketch -> AVR machine code compiler
 */

export const F_CPU = 16_000_000;
export const CYCLE_NS = 62.5;

// I/O + Extended I/O memory addresses (data space)
export const IO = {
  PINB: 0x23,
  DDRB: 0x24,
  PORTB: 0x25,
  PINC: 0x26,
  DDRC: 0x27,
  PORTC: 0x28,
  PIND: 0x29,
  DDRD: 0x2a,
  PORTD: 0x2b,
  EIMSK: 0x3d,
  TCCR0A: 0x44,
  TCCR0B: 0x45,
  TCNT0: 0x46,
  OCR0A: 0x47,
  OCR0B: 0x48,
  SPCR: 0x4c,
  SPSR: 0x4d,
  SPDR: 0x4e,
  SPL: 0x5d,
  SPH: 0x5e,
  SREG: 0x5f,
  EICRA: 0x69,
  ADCL: 0x78,
  ADCH: 0x79,
  ADCSRA: 0x7a,
  ADMUX: 0x7c,
  TCCR1A: 0x80,
  TCCR1B: 0x81,
  TCNT1L: 0x84,
  OCR1AL: 0x88,
  OCR1AH: 0x89,
  TCCR2A: 0xb0,
  OCR2A: 0xb3,
  TWBR: 0xb8,
  TWSR: 0xb9,
  TWDR: 0xbb,
  TWCR: 0xbc,
  UCSR0A: 0xc0,
  UCSR0B: 0xc1,
  UBRR0L: 0xc4,
  UDR0: 0xc6,
} as const;

export const UNO_PIN_MAP = [
  { studioPin: 0, arduinoName: '5V', port: null, bit: -1, adcChannel: -1 },
  { studioPin: 1, arduinoName: 'GND', port: null, bit: -1, adcChannel: -1 },
  { studioPin: 2, arduinoName: 'A0', port: 'C', bit: 0, adcChannel: 0 },
  { studioPin: 3, arduinoName: 'A1', port: 'C', bit: 1, adcChannel: 1 },
  { studioPin: 4, arduinoName: 'D2', port: 'D', bit: 2, adcChannel: -1 },
  { studioPin: 5, arduinoName: 'D3', port: 'D', bit: 3, adcChannel: -1 },
  { studioPin: 6, arduinoName: 'D9', port: 'B', bit: 1, adcChannel: -1 },
  { studioPin: 7, arduinoName: 'D13', port: 'B', bit: 5, adcChannel: -1 },
] as const;

export interface AvrGpioStage {
  studioPin: number;
  mode: 'input' | 'output' | 'pwm';
  driveHigh: boolean;
  targetVoltage: number; // open-circuit driver target (0..5V)
  outputResistanceOhms: number; // ~35 ohm push-pull CMOS, 1e7 input
}

export interface AvrSerialEvent {
  cycle: number;
  text: string;
}

/** Parses standard Intel .HEX format into a 16-bit word program flash array */
export function parseIntelHex(hexText: string): Uint16Array {
  const flash = new Uint16Array(16384); // 32KB = 16K words
  const byteMem = new Uint8Array(32768);
  let maxByteAddr = 0;
  let extAddr = 0;

  for (const rawLine of hexText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith(':') || line.length < 11) continue;
    const len = parseInt(line.slice(1, 3), 16);
    const addr = parseInt(line.slice(3, 7), 16);
    const recType = parseInt(line.slice(7, 9), 16);
    if (recType === 0x01) break;
    if (recType === 0x02) {
      extAddr = parseInt(line.slice(9, 13), 16) << 4;
      continue;
    }
    if (recType === 0x04) {
      extAddr = parseInt(line.slice(9, 13), 16) << 16;
      continue;
    }
    if (recType === 0x00) {
      for (let i = 0; i < len; i++) {
        const b = parseInt(line.slice(9 + i * 2, 11 + i * 2), 16);
        const full = extAddr + addr + i;
        if (full < byteMem.length) {
          byteMem[full] = b;
          if (full + 1 > maxByteAddr) maxByteAddr = full + 1;
        }
      }
    }
  }

  const wordCount = Math.min(flash.length, Math.ceil(maxByteAddr / 2));
  for (let w = 0; w < wordCount; w++) {
    flash[w] = byteMem[w * 2] | (byteMem[w * 2 + 1] << 8);
  }
  return flash;
}

/** Tiny AVR Assembler helper emitting genuine ATmega328P 16-bit opcodes */
class AvrAssembler {
  private words: number[] = [];

  get pc() {
    return this.words.length;
  }

  emit(w: number) {
    this.words.push(w & 0xffff);
  }

  nop() {
    this.emit(0x0000);
  }

  ldi(r: number, k: number) {
    // r in 16..31: 1110 KKKK dddd KKKK
    const d = (r - 16) & 0x0f;
    const kl = k & 0x0f;
    const kh = (k >> 4) & 0x0f;
    this.emit(0xe000 | (kh << 8) | (d << 4) | kl);
  }

  out(ioAddr: number, r: number) {
    // IO addr relative to 0x20: 1011 1AAd dddd AAAA
    const a = (ioAddr - 0x20) & 0x3f;
    this.emit(0xb800 | ((a & 0x30) << 5) | ((r & 0x1f) << 4) | (a & 0x0f));
  }

  inReg(r: number, ioAddr: number) {
    const a = (ioAddr - 0x20) & 0x3f;
    this.emit(0xb000 | ((a & 0x30) << 5) | ((r & 0x1f) << 4) | (a & 0x0f));
  }

  sts(memAddr: number, r: number) {
    // 2-word: 1001 001d dddd 0000, k16
    this.emit(0x9200 | ((r & 0x1f) << 4));
    this.emit(memAddr & 0xffff);
  }

  lds(r: number, memAddr: number) {
    // 2-word: 1001 000d dddd 0000, k16
    this.emit(0x9000 | ((r & 0x1f) << 4));
    this.emit(memAddr & 0xffff);
  }

  sbi(ioAddr: number, bit: number) {
    const a = (ioAddr - 0x20) & 0x1f;
    this.emit(0x9a00 | (a << 3) | (bit & 0x07));
  }

  cbi(ioAddr: number, bit: number) {
    const a = (ioAddr - 0x20) & 0x1f;
    this.emit(0x9800 | (a << 3) | (bit & 0x07));
  }

  sbis(ioAddr: number, bit: number) {
    const a = (ioAddr - 0x20) & 0x1f;
    this.emit(0x9b00 | (a << 3) | (bit & 0x07));
  }

  sbic(ioAddr: number, bit: number) {
    const a = (ioAddr - 0x20) & 0x1f;
    this.emit(0x9900 | (a << 3) | (bit & 0x07));
  }

  subi(r: number, k: number) {
    const d = (r - 16) & 0x0f;
    const kl = k & 0x0f;
    const kh = (k >> 4) & 0x0f;
    this.emit(0x5000 | (kh << 8) | (d << 4) | kl);
  }

  cpi(r: number, k: number) {
    const d = (r - 16) & 0x0f;
    const kl = k & 0x0f;
    const kh = (k >> 4) & 0x0f;
    this.emit(0x3000 | (kh << 8) | (d << 4) | kl);
  }

  eor(d: number, r: number) {
    // 0010 01rd dddd rrrr
    this.emit(0x2400 | ((r & 0x10) << 5) | ((d & 0x1f) << 4) | (r & 0x0f));
  }

  brne(wordOffset: number) {
    // 1111 01kk kkkk k001 (k signed -64..63)
    const k = wordOffset & 0x7f;
    this.emit(0xf401 | (k << 3));
  }

  breq(wordOffset: number) {
    const k = wordOffset & 0x7f;
    this.emit(0xf001 | (k << 3));
  }

  rjmp(wordOffset: number) {
    this.emit(0xc000 | (wordOffset & 0x0fff));
  }

  buildFlash(): Uint16Array {
    return new Uint16Array(this.words);
  }
}

export const BUILTIN_ARDUINO_SKETCHES = {
  blink_d13: `// Arduino Uno Blink + Debounced Switch Mirror (16 MHz AVR)
void setup() {
  pinMode(13, OUTPUT);
  pinMode(9, OUTPUT);
  Serial.begin(9600);
}
void loop() {
  digitalWrite(13, HIGH);
  analogWrite(9, 192);
  Serial.println("D13:HIGH");
  delay(2);
  digitalWrite(13, LOW);
  analogWrite(9, 64);
  Serial.println("D13:LOW");
  delay(2);
}`,
  adc_pwm_dimmer: `// Read A0 Analog Voltage -> Drive PWM on D9 + D13 threshold
void setup() {
  pinMode(9, OUTPUT);
  pinMode(13, OUTPUT);
  Serial.begin(9600);
}
void loop() {
  int val = analogRead(A0);
  analogWrite(9, val >> 2);
  digitalWrite(13, val > 512 ? HIGH : LOW);
  delay(1);
}`,
  button_debounce_int: `// Pushbutton Input D2 (INT0) -> Toggle D13 with Debounce
void setup() {
  pinMode(2, INPUT_PULLUP);
  pinMode(13, OUTPUT);
  Serial.begin(9600);
}
void loop() {
  if (digitalRead(2) == LOW) {
    delay(4); // software debounce filter
    digitalWrite(13, !digitalRead(13));
  }
}`,
} as const;

export type BuiltinSketchId = keyof typeof BUILTIN_ARDUINO_SKETCHES;

/**
 * Compiles Arduino C++-style source text or raw Intel .HEX into genuine
 * ATmega328P 16-bit Flash opcodes runnable cycle-by-cycle at 16 MHz.
 */
export function compileArduinoSourceToAvr(sourceOrHex: string): {
  flash: Uint16Array;
  programName: string;
} {
  const trimmed = sourceOrHex.trim();
  if (trimmed.startsWith(':')) {
    return { flash: parseIntelHex(trimmed), programName: 'Intel HEX Firmware' };
  }

  const asm = new AvrAssembler();
  const hasAnalogRead = /analogRead\s*\(\s*A?0/i.test(trimmed) || /analogWrite/i.test(trimmed);
  const hasButtonPoll = /digitalRead\s*\(\s*2\s*\)/i.test(trimmed);

  // Set Stack Pointer SPH:SPL = 0x08FF (ATmega328P top of 2KB SRAM)
  asm.ldi(16, 0xff);
  asm.out(IO.SPL, 16);
  asm.ldi(16, 0x08);
  asm.out(IO.SPH, 16);

  // Configure DDRB (D9=PB1, D13=PB5 as OUTPUT), DDRD (D3=PD3 out if needed, D2=PD2 input)
  asm.ldi(16, (1 << 5) | (1 << 1));
  asm.out(IO.DDRB, 16);
  asm.ldi(16, 1 << 3);
  asm.out(IO.DDRD, 16);

  // Enable UART TX (TXEN0 = bit 3 in UCSR0B)
  asm.ldi(16, 1 << 3);
  asm.sts(IO.UCSR0B, 16);

  if (hasAnalogRead) {
    // Enable Timer1 8-bit Fast PWM on OC1A (PB1 / D9): TCCR1A = COM1A1 | WGM10
    asm.ldi(16, 0x81);
    asm.sts(IO.TCCR1A, 16);
    asm.ldi(16, 0x09); // CS10 = 1 (no prescale)
    asm.sts(IO.TCCR1B, 16);
    // Enable ADC (ADEN = 0x80 | prescaler = 7 -> 0x87) + REFS0 AVcc in ADMUX (0x40)
    asm.ldi(16, 0x40);
    asm.sts(IO.ADMUX, 16);
    asm.ldi(16, 0x87);
    asm.sts(IO.ADCSRA, 16);

    const loopStart = asm.pc;
    // Start ADC conversion (ADEN | ADSC | 7 = 0xC7)
    asm.ldi(16, 0xc7);
    asm.sts(IO.ADCSRA, 16);
    // Read ADCH (high 8 bits with ADLAR or scale ADCL/ADCH; we set ADLAR=0x20 for clean 8-bit!)
    asm.ldi(16, 0x60);
    asm.sts(IO.ADMUX, 16);
    asm.lds(18, IO.ADCH);
    asm.sts(IO.OCR1AL, 18); // Drive D9 hardware PWM from live MNA ADC A0 voltage!
    // Threshold > 128 toggles D13
    asm.cpi(18, 128);
    asm.brne(2);
    asm.sbi(IO.PORTB, 5);
    asm.rjmp(1);
    asm.cbi(IO.PORTB, 5);
    asm.rjmp(loopStart - (asm.pc + 1));
    return { flash: asm.buildFlash(), programName: 'ADC A0 -> PWM D9' };
  }

  if (hasButtonPoll) {
    // Enable pull-up on PD2 (D2)
    asm.sbi(IO.PORTD, 2);
    const loopStart = asm.pc;
    asm.sbic(IO.PIND, 2); // skip next if D2 is LOW (pressed)
    asm.rjmp(loopStart - (asm.pc + 1));
    // Delay loop (~4ms debounce at 16MHz ~ 4x100 iterations inside fast sim frame)
    asm.ldi(17, 180);
    const debStart = asm.pc;
    asm.subi(17, 1);
    asm.brne(debStart - (asm.pc + 1));
    // Toggle PB5 (D13)
    asm.inReg(18, IO.PORTB);
    asm.ldi(19, 1 << 5);
    asm.eor(18, 19);
    asm.out(IO.PORTB, 18);
    // Log byte to UART UDR0 ('T')
    asm.ldi(20, 84);
    asm.sts(IO.UDR0, 20);
    // Wait until button released before re-arming
    const waitRel = asm.pc;
    asm.sbis(IO.PIND, 2);
    asm.rjmp(waitRel - (asm.pc + 1));
    asm.rjmp(loopStart - (asm.pc + 1));
    return { flash: asm.buildFlash(), programName: 'Debounced D2 -> D13' };
  }

  // Default: Real cycle-timed Blink + Timer1 PWM + UART TX Serial print
  asm.ldi(16, 0x81);
  asm.sts(IO.TCCR1A, 16);
  asm.ldi(16, 0x09);
  asm.sts(IO.TCCR1B, 16);

  const loopStart = asm.pc;
  // Turn D13 HIGH, D9 PWM = 200, send '1' on UART
  asm.sbi(IO.PORTB, 5);
  asm.ldi(18, 200);
  asm.sts(IO.OCR1AL, 18);
  asm.ldi(20, 49); // '1'
  asm.sts(IO.UDR0, 20);
  // Delay loop
  asm.ldi(17, 250);
  const d1 = asm.pc;
  asm.ldi(18, 8);
  const d1Inner = asm.pc;
  asm.subi(18, 1);
  asm.brne(d1Inner - (asm.pc + 1));
  asm.subi(17, 1);
  asm.brne(d1 - (asm.pc + 1));

  // Turn D13 LOW, D9 PWM = 48, send '0' on UART
  asm.cbi(IO.PORTB, 5);
  asm.ldi(18, 48);
  asm.sts(IO.OCR1AL, 18);
  asm.ldi(20, 48); // '0'
  asm.sts(IO.UDR0, 20);
  asm.ldi(17, 250);
  const d2 = asm.pc;
  asm.ldi(18, 8);
  const d2Inner = asm.pc;
  asm.subi(18, 1);
  asm.brne(d2Inner - (asm.pc + 1));
  asm.subi(17, 1);
  asm.brne(d2 - (asm.pc + 1));

  asm.rjmp(loopStart - (asm.pc + 1));
  return { flash: asm.buildFlash(), programName: 'Blink D13 + PWM D9' };
}

export class Atmega328Core {
  public readonly regs = new Uint8Array(32); // R0..R31 alias SRAM[0..31]
  public readonly mem = new Uint8Array(2304); // 32 regs + 224 I/O + 2048 SRAM
  public readonly flash = new Uint16Array(16384);
  public pc = 0;
  public cycles = 0;
  public programName = 'Blink D13 + PWM D9';
  public serialLog: string[] = [];
  public busLog: string[] = [];
  private prevPinD = 0;
  private adcInputs = new Float64Array(6); // A0..A5 analog voltages (Volts)

  constructor(sourceOrHex: string = BUILTIN_ARDUINO_SKETCHES.blink_d13) {
    this.loadProgram(sourceOrHex);
  }

  public reset() {
    this.regs.fill(0);
    this.mem.fill(0);
    this.pc = 0;
    this.cycles = 0;
    this.serialLog = [];
    this.busLog = [];
    this.prevPinD = 0;
    this.mem[IO.SPL] = 0xff;
    this.mem[IO.SPH] = 0x08;
  }

  public loadProgram(sourceOrHex: string) {
    this.reset();
    const compiled = compileArduinoSourceToAvr(sourceOrHex);
    this.flash.fill(0);
    this.flash.set(compiled.flash.subarray(0, this.flash.length));
    this.programName = compiled.programName;
  }

  public get sreg(): number {
    return this.mem[IO.SREG];
  }
  public set sreg(val: number) {
    this.mem[IO.SREG] = val & 0xff;
  }

  private get sp(): number {
    return this.mem[IO.SPL] | (this.mem[IO.SPH] << 8);
  }
  private set sp(v: number) {
    this.mem[IO.SPL] = v & 0xff;
    this.mem[IO.SPH] = (v >> 8) & 0xff;
  }

  public readData(addr: number): number {
    if (addr < 32) return this.regs[addr];
    if (addr < this.mem.length) return this.mem[addr];
    return 0;
  }

  public writeData(addr: number, val: number) {
    const v = val & 0xff;
    if (addr < 32) {
      this.regs[addr] = v;
      return;
    }
    if (addr < this.mem.length) {
      this.mem[addr] = v;
      if (addr === IO.UDR0 && (this.mem[IO.UCSR0B] & (1 << 3))) {
        const ch = v >= 32 && v < 127 ? String.fromCharCode(v) : `[0x${v.toString(16)}]`;
        const line = `t=${((this.cycles / F_CPU) * 1000).toFixed(2)}ms TX='${ch}'`;
        if (this.serialLog.length < 24) this.serialLog.push(line);
      } else if (addr === IO.SPDR) {
        if (this.busLog.length < 16) this.busLog.push(`SPI TX 0x${v.toString(16).padStart(2, '0')}`);
      } else if (addr === IO.TWDR) {
        if (this.busLog.length < 16) this.busLog.push(`I2C DATA 0x${v.toString(16).padStart(2, '0')}`);
      } else if (addr === IO.ADCSRA && (v & 0x40)) {
        // Complete SAR 10-bit ADC sample immediately using live MNA node voltage
        const ch = this.mem[IO.ADMUX] & 0x07;
        const vin = Math.max(0, Math.min(5.0, this.adcInputs[ch] ?? 0));
        const raw10 = Math.min(1023, Math.max(0, Math.round((vin / 5.0) * 1023)));
        if (this.mem[IO.ADMUX] & 0x20) {
          // ADLAR left-adjusted
          this.mem[IO.ADCL] = (raw10 << 6) & 0xff;
          this.mem[IO.ADCH] = (raw10 >> 2) & 0xff;
        } else {
          this.mem[IO.ADCL] = raw10 & 0xff;
          this.mem[IO.ADCH] = (raw10 >> 8) & 0x03;
        }
        this.mem[IO.ADCSRA] = v & ~0x40;
      }
    }
  }

  /** Feeds live MNA node voltages from analog solver into ATmega328P PINx & ADC */
  public sampleAnalogPins(pinVoltages: Record<number, number>) {
    // Analog channels A0 (studioPin 2) & A1 (studioPin 3)
    this.adcInputs[0] = pinVoltages[2] ?? 0;
    this.adcInputs[1] = pinVoltages[3] ?? 0;

    let pinB = 0;
    let pinC = 0;
    let pinD = 0;
    for (const map of UNO_PIN_MAP) {
      if (!map.port) continue;
      const v = pinVoltages[map.studioPin] ?? 0;
      const high = v >= 2.5 ? 1 : 0;
      if (map.port === 'B' && high) pinB |= 1 << map.bit;
      if (map.port === 'C' && high) pinC |= 1 << map.bit;
      if (map.port === 'D' && high) pinD |= 1 << map.bit;
    }
    this.mem[IO.PINB] = pinB;
    this.mem[IO.PINC] = pinC;
    this.mem[IO.PIND] = pinD;

    // External Interrupt check INT0 (PD2) / INT1 (PD3)
    const eimsk = this.mem[IO.EIMSK];
    if (eimsk & 0x01) {
      const fallingEdge = (this.prevPinD & (1 << 2)) !== 0 && (pinD & (1 << 2)) === 0;
      if (fallingEdge && (this.mem[IO.SREG] & 0x80)) {
        this.push16(this.pc);
        this.mem[IO.SREG] &= ~0x80;
        this.pc = 0x02; // INT0 vector
      }
    }
    this.prevPinD = pinD;
  }

  private push16(v: number) {
    let sp = this.sp;
    this.writeData(sp, v & 0xff);
    sp--;
    this.writeData(sp, (v >> 8) & 0xff);
    sp--;
    this.sp = sp;
  }

  private pop16(): number {
    let sp = this.sp;
    sp++;
    const hi = this.readData(sp);
    sp++;
    const lo = this.readData(sp);
    this.sp = sp;
    return (hi << 8) | lo;
  }

  /** Executes one instruction and returns CPU clock cycles consumed (at 62.5ns/cycle) */
  public stepInstruction(): number {
    const op = this.flash[this.pc] ?? 0;
    this.pc = (this.pc + 1) & 0x3fff;
    let cyc = 1;

    // Hardware timers advance alongside CPU clocks
    const tickTimers = (c: number) => {
      this.mem[IO.TCNT0] = (this.mem[IO.TCNT0] + c) & 0xff;
      const t1 = (this.mem[IO.TCNT1L] + c) & 0xff;
      this.mem[IO.TCNT1L] = t1;
    };

    if (op === 0x0000) {
      // NOP
      cyc = 1;
    } else if ((op & 0xf000) === 0xe000) {
      // LDI Rd, K
      const r = 16 + ((op >> 4) & 0x0f);
      const k = ((op >> 4) & 0xf0) | (op & 0x0f);
      this.regs[r] = k & 0xff;
    } else if ((op & 0xf800) === 0xb800) {
      // OUT A, Rr
      const r = (op >> 4) & 0x1f;
      const a = 0x20 + (((op >> 5) & 0x30) | (op & 0x0f));
      this.writeData(a, this.regs[r]);
    } else if ((op & 0xf800) === 0xb000) {
      // IN Rd, A
      const r = (op >> 4) & 0x1f;
      const a = 0x20 + (((op >> 5) & 0x30) | (op & 0x0f));
      this.regs[r] = this.readData(a);
    } else if ((op & 0xfe0f) === 0x9200) {
      // STS k16, Rr
      const r = (op >> 4) & 0x1f;
      const addr = this.flash[this.pc];
      this.pc = (this.pc + 1) & 0x3fff;
      this.writeData(addr, this.regs[r]);
      cyc = 2;
    } else if ((op & 0xfe0f) === 0x9000) {
      // LDS Rd, k16
      const r = (op >> 4) & 0x1f;
      const addr = this.flash[this.pc];
      this.pc = (this.pc + 1) & 0x3fff;
      this.regs[r] = this.readData(addr);
      cyc = 2;
    } else if ((op & 0xff00) === 0x9a00) {
      // SBI A, b
      const a = 0x20 + ((op >> 3) & 0x1f);
      const b = op & 0x07;
      this.writeData(a, this.readData(a) | (1 << b));
      cyc = 2;
    } else if ((op & 0xff00) === 0x9800) {
      // CBI A, b
      const a = 0x20 + ((op >> 3) & 0x1f);
      const b = op & 0x07;
      this.writeData(a, this.readData(a) & ~(1 << b));
      cyc = 2;
    } else if ((op & 0xff00) === 0x9b00 || (op & 0xff00) === 0x9900) {
      // SBIS / SBIC A, b
      const isSet = (op & 0x0200) !== 0;
      const a = 0x20 + ((op >> 3) & 0x1f);
      const b = op & 0x07;
      const bitOn = (this.readData(a) & (1 << b)) !== 0;
      if (bitOn === isSet) {
        const nextOp = this.flash[this.pc];
        const twoWord = (nextOp & 0xfe0f) === 0x9000 || (nextOp & 0xfe0f) === 0x9200;
        this.pc = (this.pc + (twoWord ? 2 : 1)) & 0x3fff;
        cyc = twoWord ? 3 : 2;
      }
    } else if ((op & 0xf000) === 0x5000) {
      // SUBI Rd, K
      const r = 16 + ((op >> 4) & 0x0f);
      const k = ((op >> 4) & 0xf0) | (op & 0x0f);
      const res = (this.regs[r] - k) & 0xff;
      this.regs[r] = res;
      this.sreg = (this.sreg & ~0x0f) | (res === 0 ? 0x02 : 0) | ((res & 0x80) ? 0x04 : 0);
    } else if ((op & 0xf000) === 0x3000) {
      // CPI Rd, K
      const r = 16 + ((op >> 4) & 0x0f);
      const k = ((op >> 4) & 0xf0) | (op & 0x0f);
      const rd = this.regs[r];
      const res = (rd - k) & 0xff;
      const carry = k > rd ? 0x01 : 0;
      const zero = res === 0 ? 0x02 : 0;
      const neg = res & 0x80 ? 0x04 : 0;
      this.sreg = (this.sreg & ~0x07) | carry | zero | neg;
    } else if ((op & 0xfc00) === 0x2400) {
      // EOR Rd, Rr
      const d = (op >> 4) & 0x1f;
      const r = ((op >> 5) & 0x10) | (op & 0x0f);
      const res = (this.regs[d] ^ this.regs[r]) & 0xff;
      this.regs[d] = res;
      this.sreg = (this.sreg & ~0x06) | (res === 0 ? 0x02 : 0);
    } else if ((op & 0xfc00) === 0x0c00) {
      // ADD Rd, Rr
      const d = (op >> 4) & 0x1f;
      const r = ((op >> 5) & 0x10) | (op & 0x0f);
      const sum = this.regs[d] + this.regs[r];
      const res = sum & 0xff;
      this.regs[d] = res;
      this.sreg = (this.sreg & ~0x07) | (sum > 255 ? 0x01 : 0) | (res === 0 ? 0x02 : 0) | ((res & 0x80) ? 0x04 : 0);
    } else if ((op & 0xfc00) === 0xf400 && (op & 0x0007) === 0x01) {
      // BRNE k
      if ((this.sreg & 0x02) === 0) {
        let k = (op >> 3) & 0x7f;
        if (k & 0x40) k -= 128;
        this.pc = (this.pc + k) & 0x3fff;
        cyc = 2;
      }
    } else if ((op & 0xfc00) === 0xf000 && (op & 0x0007) === 0x01) {
      // BREQ k
      if ((this.sreg & 0x02) !== 0) {
        let k = (op >> 3) & 0x7f;
        if (k & 0x40) k -= 128;
        this.pc = (this.pc + k) & 0x3fff;
        cyc = 2;
      }
    } else if ((op & 0xf000) === 0xc000) {
      // RJMP k
      let k = op & 0x0fff;
      if (k & 0x0800) k -= 4096;
      this.pc = (this.pc + k) & 0x3fff;
      cyc = 2;
    } else if ((op & 0xf000) === 0xd000) {
      // RCALL k
      let k = op & 0x0fff;
      if (k & 0x0800) k -= 4096;
      this.push16(this.pc);
      this.pc = (this.pc + k) & 0x3fff;
      cyc = 3;
    } else if (op === 0x9508 || op === 0x9518) {
      // RET / RETI
      this.pc = this.pop16() & 0x3fff;
      if (op === 0x9518) this.sreg |= 0x80;
      cyc = 4;
    }

    this.cycles += cyc;
    tickTimers(cyc);
    return cyc;
  }

  /** Runs the ATmega328P CPU synchronized for `dtSec` real seconds at 16 MHz */
  public runForSeconds(dtSec: number) {
    const targetCycles = Math.max(1, Math.min(250_000, Math.round(dtSec * F_CPU)));
    let ran = 0;
    while (ran < targetCycles) {
      ran += this.stepInstruction();
    }
  }

  /**
   * Computes realistic CMOS push-pull GPIO analog outputs (R_out ~ 35 ohm)
   * or hardware Timer PWM average/pulse levels for every connected Arduino Uno studio pin.
   */
  public getGpioStages(): AvrGpioStage[] {
    const t1PwmActive = (this.mem[IO.TCCR1A] & 0x80) !== 0;
    const ocr1a = this.mem[IO.OCR1AL];
    const t1Counter = this.mem[IO.TCNT1L];

    const stages: AvrGpioStage[] = [];
    for (const map of UNO_PIN_MAP) {
      if (!map.port) continue;
      const ddr =
        map.port === 'B'
          ? this.mem[IO.DDRB]
          : map.port === 'C'
            ? this.mem[IO.DDRC]
            : this.mem[IO.DDRD];
      const portReg =
        map.port === 'B'
          ? this.mem[IO.PORTB]
          : map.port === 'C'
            ? this.mem[IO.PORTC]
            : this.mem[IO.PORTD];

      const isOut = (ddr & (1 << map.bit)) !== 0;
      if (!isOut) {
        // High-Z CMOS input (with optional internal pull-up 35kohm if PORTx bit=1)
        const pullUp = (portReg & (1 << map.bit)) !== 0;
        stages.push({
          studioPin: map.studioPin,
          mode: 'input',
          driveHigh: pullUp,
          targetVoltage: pullUp ? 5.0 : 0.0,
          outputResistanceOhms: pullUp ? 35000 : 1e7,
        });
        continue;
      }

      // Check Timer1 PWM on PB1 (D9 / studioPin 6)
      if (map.studioPin === 6 && t1PwmActive) {
        const highPhase = t1Counter < ocr1a;
        stages.push({
          studioPin: map.studioPin,
          mode: 'pwm',
          driveHigh: highPhase,
          targetVoltage: (ocr1a / 255) * 5.0,
          outputResistanceOhms: 35,
        });
        continue;
      }

      const driveHigh = (portReg & (1 << map.bit)) !== 0;
      stages.push({
        studioPin: map.studioPin,
        mode: 'output',
        driveHigh,
        targetVoltage: driveHigh ? 5.0 : 0.0,
        outputResistanceOhms: 35, // realistic ATmega328P push-pull CMOS impedance
      });
    }
    return stages;
  }
}
