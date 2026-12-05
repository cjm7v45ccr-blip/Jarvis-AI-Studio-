/**
 * Master Catalog of all 94 Official Tinkercad Circuits Components (+ Schematic GND / +5V Rail)
 * Single source of truth for palette search, 2D pin layouts, 3D model mapping, and SPICE physics.
 */

export type ComponentCategory =
  | 'all'
  | 'sensors'
  | 'basic'
  | 'lighting'
  | 'actuators'
  | 'power'
  | 'instruments'
  | 'boards'
  | 'ics'
  | 'logic';

export type ComponentKind =
  // Schematic power rails
  | 'ground'
  | 'vcc_rail'
  // Sensors (14)
  | 'temp_sensor'
  | 'ultrasonic_3'
  | 'ultrasonic'
  | 'photoresistor'
  | 'photodiode'
  | 'ambient_light'
  | 'flex_sensor'
  | 'force_sensor'
  | 'ir_sensor'
  | 'ir_remote'
  | 'pir_sensor'
  | 'soil_moisture'
  | 'tilt_sensor'
  | 'gas_sensor'
  // Passive components & controls (11)
  | 'resistor'
  | 'capacitor'
  | 'polarized_cap'
  | 'diode'
  | 'zener_diode'
  | 'inductor'
  | 'pushbutton'
  | 'slide_switch'
  | 'potentiometer'
  | 'dip_switch'
  | 'keypad_4x4'
  // LEDs, lighting & displays (8)
  | 'led'
  | 'rgb_led'
  | 'light_bulb'
  | 'neopixel'
  | 'seven_seg'
  | 'seven_seg_clock'
  | 'lcd_16x2'
  | 'lcd_16x2_i2c'
  // Motors & actuators (6)
  | 'vibration_motor'
  | 'dc_motor'
  | 'dc_motor_encoder'
  | 'servo'
  | 'hobby_gearmotor'
  | 'buzzer'
  // Power (10 incl voltage)
  | 'voltage'
  | 'battery_9v'
  | 'battery_1v5_array'
  | 'coin_cell'
  | 'solar_cell'
  | 'potato_battery'
  | 'lemon_battery'
  | 'power_supply'
  | 'lm7805'
  | 'ld1117v33'
  // Prototyping & test tools (6)
  | 'breadboard'
  | 'voltmeter'
  | 'function_gen'
  | 'oscilloscope'
  | 'header_8pin'
  | 'usb_a'
  // Boards & microcontrollers (4)
  | 'microbit'
  | 'microbit_breakout'
  | 'arduino_uno'
  | 'attiny'
  // Semiconductors & ICs (14)
  | 'opamp'
  | 'timer_555'
  | 'ic_556'
  | 'ic_lm339'
  | 'ic_lm393'
  | 'ic_4n35'
  | 'transistor'
  | 'pnp_bjt'
  | 'mosfet'
  | 'pmos'
  | 'tip120'
  | 'relay'
  | 'relay_dpdt'
  | 'l293d'
  // Logic gates & digital ICs (22)
  | 'ic_74hc00'
  | 'ic_74hc02'
  | 'ic_74hc08'
  | 'ic_74hc32'
  | 'ic_74hc86'
  | 'ic_74hc04'
  | 'ic_74hc14'
  | 'ic_74hc132'
  | 'ic_74hc10'
  | 'ic_74hc11'
  | 'ic_74hc27'
  | 'ic_74hc20'
  | 'ic_74hc21'
  | 'ic_74hc73'
  | 'ic_74hc74'
  | 'ic_74hc75'
  | 'ic_74hc93'
  | 'ic_74hc283'
  | 'ic_74hc595'
  | 'ic_74hc4017'
  | 'ic_cd4511'
  | 'ic_pcf8574';

export interface CatalogPinSpec {
  x: number;
  y: number;
  name: string;
}

export interface ComponentCatalogItem {
  kind: ComponentKind;
  modelId: string; // matches Tinkercad 3D model builder id
  name: string;
  category: Exclude<ComponentCategory, 'all'>;
  prefix: string;
  defaultValue: string;
  pkg: string;
  desc: string;
  dip?: {
    pins: number;
    code: string;
    sub: string;
    sym?: 'nand' | 'nor' | 'and' | 'or' | 'xor' | 'not' | 'schmitt' | 'ff' | 'reg' | 'cnt' | 'add' | 'seg' | 'i2c' | 'opamp';
  };
}

export const CATEGORY_LABELS: Array<{ id: ComponentCategory; label: string; color: string }> = [
  { id: 'all', label: 'All', color: '#38d9f5' },
  { id: 'basic', label: 'Passive', color: '#f59e0b' },
  { id: 'sensors', label: 'Sensors', color: '#10b981' },
  { id: 'lighting', label: 'Displays', color: '#f43f5e' },
  { id: 'actuators', label: 'Motors', color: '#3b82f6' },
  { id: 'power', label: 'Power', color: '#eab308' },
  { id: 'instruments', label: 'Tools', color: '#06b6d4' },
  { id: 'boards', label: 'Boards', color: '#8b5cf6' },
  { id: 'ics', label: 'Analog IC', color: '#ec4899' },
  { id: 'logic', label: '74HC Logic', color: '#6366f1' },
];

export const COMPONENT_CATALOG: ComponentCatalogItem[] = [
  // Sensors (14)
  { kind: 'temp_sensor', modelId: 'tmp36', name: 'Temperature sensor (TMP36)', category: 'sensors', prefix: 'U', defaultValue: 'TMP36', pkg: 'TO-92 (3 pins)', desc: 'Low-voltage analog temperature sensor outputting 10 mV/C.' },
  { kind: 'ultrasonic_3', modelId: 'ultrasonic-3', name: 'Ultrasonic distance (3-pin)', category: 'sensors', prefix: 'US', defaultValue: 'PING', pkg: 'PING))) (3 pins)', desc: 'Single-pin SIG ultrasonic rangefinder with twin 40 kHz transducers.' },
  { kind: 'ultrasonic', modelId: 'ultrasonic-4', name: 'Ultrasonic distance (4-pin)', category: 'sensors', prefix: 'US', defaultValue: 'HC-SR04', pkg: 'HC-SR04 (4 pins)', desc: 'Dual-transducer ultrasonic sensor with separate Trigger and Echo pins.' },
  { kind: 'photoresistor', modelId: 'photoresistor', name: 'Photoresistor', category: 'sensors', prefix: 'LDR', defaultValue: 'CdS LDR', pkg: 'Radial Cell (2 pins)', desc: 'Light-dependent resistor (LDR) with serpentine cadmium sulfide track.' },
  { kind: 'photodiode', modelId: 'photodiode', name: 'Photodiode', category: 'sensors', prefix: 'PD', defaultValue: 'PhotoDiode', pkg: '5mm Clear Dome', desc: 'Semiconductor light detector generating current proportional to light.' },
  { kind: 'ambient_light', modelId: 'ambient-light', name: 'Ambient light sensor', category: 'sensors', prefix: 'ALS', defaultValue: 'Phototransistor', pkg: 'Mini Sensor (2 pins)', desc: 'Compact visible-spectrum phototransistor for ambient brightness.' },
  { kind: 'flex_sensor', modelId: 'flex-sensor', name: 'Flex sensor', category: 'sensors', prefix: 'FLX', defaultValue: '25k Flex', pkg: 'Polyimide Strip', desc: 'Bendable resistive strip whose resistance rises as it flexes.' },
  { kind: 'force_sensor', modelId: 'force-sensor', name: 'Force sensor', category: 'sensors', prefix: 'FSR', defaultValue: '10k FSR', pkg: 'Circular FSR Pad', desc: 'Force-sensitive resistor with interdigitated conductive pad.' },
  { kind: 'ir_sensor', modelId: 'ir-sensor', name: 'IR sensor', category: 'sensors', prefix: 'IR', defaultValue: 'TSOP382', pkg: 'TSOP (3 pins)', desc: '38 kHz demodulating infrared receiver with domed front lens.' },
  { kind: 'ir_remote', modelId: 'ir-remote', name: 'IR remote', category: 'sensors', prefix: 'REM', defaultValue: 'NEC 21-Key', pkg: 'Handheld TX', desc: 'NEC-protocol infrared remote control transmitter.' },
  { kind: 'pir_sensor', modelId: 'pir-sensor', name: 'PIR sensor', category: 'sensors', prefix: 'PIR', defaultValue: 'HC-SR501', pkg: 'Fresnel Dome', desc: 'Passive infrared motion detector with faceted white lens.' },
  { kind: 'soil_moisture', modelId: 'soil-moisture', name: 'Soil moisture sensor', category: 'sensors', prefix: 'SOIL', defaultValue: 'Moisture', pkg: 'Dual-Prong Probe', desc: 'Forked conductive PCB probe measuring soil moisture.' },
  { kind: 'tilt_sensor', modelId: 'tilt-sensor', name: 'Tilt sensor (2-pin)', category: 'sensors', prefix: 'TILT', defaultValue: 'SW-200D', pkg: 'Roll-Ball Can', desc: 'Cylindrical orientation switch closing when upright.' },
  { kind: 'gas_sensor', modelId: 'gas-sensor', name: 'Gas sensor', category: 'sensors', prefix: 'MQ', defaultValue: 'MQ-2', pkg: 'Steel Mesh (6 pins)', desc: 'Stainless-steel mesh gas detector module for smoke/gases.' },

  // Passive components & controls (11)
  { kind: 'resistor', modelId: 'resistor', name: 'Resistor', category: 'basic', prefix: 'R', defaultValue: '1k', pkg: 'Axial 1/4W', desc: 'Color-coded axial resistor limiting current and dividing voltage.' },
  { kind: 'capacitor', modelId: 'ceramic-cap', name: 'Ceramic capacitor', category: 'basic', prefix: 'C', defaultValue: '100nF', pkg: 'Radial Disc', desc: 'Non-polarized ceramic disc capacitor for decoupling and filtering.' },
  { kind: 'polarized_cap', modelId: 'polarized-cap', name: 'Polarized capacitor', category: 'basic', prefix: 'CP', defaultValue: '47uF', pkg: 'Electrolytic Can', desc: 'High-capacitance polarized aluminum electrolytic cylinder.' },
  { kind: 'diode', modelId: 'diode', name: 'Diode', category: 'basic', prefix: 'D', defaultValue: '1N4007', pkg: 'DO-41 Axial', desc: 'Silicon rectifier diode allowing current flow in one direction.' },
  { kind: 'zener_diode', modelId: 'zener-diode', name: 'Zener diode', category: 'basic', prefix: 'DZ', defaultValue: '5.1V', pkg: 'DO-35 Glass', desc: 'Voltage-reference diode clamping reliably in reverse breakdown.' },
  { kind: 'inductor', modelId: 'inductor', name: 'Inductor', category: 'basic', prefix: 'L', defaultValue: '10mH', pkg: 'Copper Coil', desc: 'Magnetic-core wire coil storing energy in a magnetic field.' },
  { kind: 'pushbutton', modelId: 'pushbutton', name: 'Pushbutton', category: 'basic', prefix: 'SW', defaultValue: 'Momentary', pkg: '6x6mm Tactile', desc: 'Momentary tactile switch closing contacts while pressed.' },
  { kind: 'potentiometer', modelId: 'potentiometer', name: 'Potentiometer', category: 'basic', prefix: 'RV', defaultValue: '10k', pkg: 'Rotary Dial', desc: 'Three-terminal variable resistor with rotatable wiper knob.' },
  { kind: 'slide_switch', modelId: 'slideswitch', name: 'Slideswitch', category: 'basic', prefix: 'SW', defaultValue: 'SPDT', pkg: 'Mini Slide', desc: 'Single-pole double-throw latching slide switch.' },
  { kind: 'dip_switch', modelId: 'dip-switch', name: 'DIP switch (SPST x4)', category: 'basic', prefix: 'DSW', defaultValue: '4-Pos DIP', pkg: 'DIP Block', desc: 'Bank of miniature rocker switches in a DIP package.' },
  { kind: 'keypad_4x4', modelId: 'keypad-4x4', name: 'Keypad 4x4', category: 'basic', prefix: 'KEY', defaultValue: '4x4 Matrix', pkg: '16-Key Matrix', desc: 'Row-column multiplexed membrane keypad (0-9, A-D, *, #).' },

  // LEDs, lighting & displays (8)
  { kind: 'led', modelId: 'led', name: 'LED', category: 'lighting', prefix: 'LED', defaultValue: 'Red 2V', pkg: '5mm T-1 3/4', desc: 'Standard single-color light-emitting diode.' },
  { kind: 'rgb_led', modelId: 'led-rgb', name: 'LED RGB', category: 'lighting', prefix: 'RGB', defaultValue: 'RGB Common', pkg: '5mm 4-Lead', desc: 'Tri-color red, green, and blue LED.' },
  { kind: 'light_bulb', modelId: 'light-bulb', name: 'Light bulb (automotive)', category: 'lighting', prefix: 'LP', defaultValue: '12V 3W', pkg: 'Bayonet Lamp', desc: 'Incandescent filament lamp with metallic screw/bayonet base.' },
  { kind: 'neopixel', modelId: 'neopixel', name: 'NeoPixel 12-LED Ring', category: 'lighting', prefix: 'NPX', defaultValue: 'WS2812B x12', pkg: '12-LED Ring', desc: 'Addressable RGB 5050 LED ring controlled over single-wire data.' },
  { kind: 'seven_seg', modelId: 'seven-seg', name: '7 segment display', category: 'lighting', prefix: 'SEG', defaultValue: '7-Seg CC', pkg: 'Single Digit', desc: 'Seven-bar plus decimal-point LED numeric display.' },
  { kind: 'seven_seg_clock', modelId: 'seven-seg-clock', name: '7 segment clock display', category: 'lighting', prefix: 'CLK', defaultValue: '4-Digit I2C', pkg: 'Clock Matrix', desc: 'Four-digit multiplexed 7-segment display with clock colon.' },
  { kind: 'lcd_16x2', modelId: 'lcd-16x2', name: 'LCD 16x2', category: 'lighting', prefix: 'LCD', defaultValue: 'HD44780', pkg: 'Parallel 16-pin', desc: '16-column by 2-row backlit character liquid crystal display.' },
  { kind: 'lcd_16x2_i2c', modelId: 'lcd-16x2-i2c', name: 'LCD 16x2 (I2C)', category: 'lighting', prefix: 'LCD', defaultValue: '0x27 I2C', pkg: 'I2C Backpack', desc: '16x2 character LCD with PCF8574 serial I2C interface.' },

  // Motors & actuators (6)
  { kind: 'vibration_motor', modelId: 'vibration-motor', name: 'Vibration motor', category: 'actuators', prefix: 'VIB', defaultValue: '3V ERM', pkg: '10mm Pancake', desc: 'Flat eccentric rotating mass haptic vibration motor.' },
  { kind: 'dc_motor', modelId: 'dc-motor', name: 'DC motor', category: 'actuators', prefix: 'M', defaultValue: '6V DC', pkg: 'Brushed Can', desc: 'Brushed permanent-magnet DC motor with spinning output shaft.' },
  { kind: 'dc_motor_encoder', modelId: 'dc-motor-encoder', name: 'DC motor with encoder', category: 'actuators', prefix: 'ME', defaultValue: '12V Quad', pkg: 'Encoder Motor', desc: 'DC motor with rear quadrature Hall encoder.' },
  { kind: 'servo', modelId: 'micro-servo', name: 'Micro servo', category: 'actuators', prefix: 'SRV', defaultValue: 'SG90 180d', pkg: 'SG90 Servo', desc: 'PWM-controlled micro servo with geared sweeping horn.' },
  { kind: 'hobby_gearmotor', modelId: 'hobby-gearmotor', name: 'Hobby gearmotor', category: 'actuators', prefix: 'GM', defaultValue: 'TT 6V', pkg: 'TT Dual-Shaft', desc: 'Plastic-geared dual-shaft DC motor for wheeled robotics.' },
  { kind: 'buzzer', modelId: 'piezo', name: 'Piezo buzzer', category: 'actuators', prefix: 'BZ', defaultValue: '2kHz Piezo', pkg: 'Acoustic Disc', desc: 'Piezoelectric sounder generating tones from PWM signals.' },

  // Power (11 incl GND & +5V Rail)
  { kind: 'voltage', modelId: 'power-supply', name: 'DC/AC Voltage Source', category: 'power', prefix: 'V', defaultValue: '5V', pkg: 'Lab Supply', desc: 'Independent DC or AC voltage source (use e.g. 5V or 9V AC 60Hz).' },
  { kind: 'battery_9v', modelId: 'battery-9v', name: '9-volt battery', category: 'power', prefix: 'BAT', defaultValue: '9V', pkg: 'PP3 Block', desc: 'Compact 9V rectangular battery with snap terminals.' },
  { kind: 'battery_1v5_array', modelId: 'battery-1v5-array', name: '1.5V battery array (4xAA)', category: 'power', prefix: 'BAT', defaultValue: '6V', pkg: '4x AA Pack', desc: 'Series-wired 4x AA cell pack supplying 6V DC.' },
  { kind: 'coin_cell', modelId: 'coin-cell', name: '3V coin cell battery', category: 'power', prefix: 'CELL', defaultValue: '3V', pkg: 'CR2032', desc: 'Compact 3V lithium coin cell.' },
  { kind: 'solar_cell', modelId: 'solar-cell', name: 'Solar cell', category: 'power', prefix: 'PV', defaultValue: '5V PV', pkg: 'Solar Panel', desc: 'Photovoltaic panel converting ambient light Lux into DC power.' },
  { kind: 'potato_battery', modelId: 'potato-battery', name: 'Potato battery', category: 'power', prefix: 'POT', defaultValue: '0.9V', pkg: 'Cu/Zn Cell', desc: 'Galvanic potato cell with internal electrochemical resistance.' },
  { kind: 'lemon_battery', modelId: 'lemon-battery', name: 'Lemon battery', category: 'power', prefix: 'LEM', defaultValue: '1.0V', pkg: 'Citric Cell', desc: 'Citric-acid electrochemical galvanic cell with Cu/Zn electrodes.' },
  { kind: 'power_supply', modelId: 'power-supply', name: 'Benchtop Power Supply', category: 'power', prefix: 'PSU', defaultValue: '12V', pkg: '0-30V Bench PSU', desc: 'Adjustable regulated benchtop DC power supply.' },
  { kind: 'lm7805', modelId: 'lm7805', name: 'LM7805 5V regulator', category: 'power', prefix: 'REG', defaultValue: '5V LDO', pkg: 'TO-220 (3 pins)', desc: 'Linear voltage regulator outputting steady 5.0V rail.' },
  { kind: 'ld1117v33', modelId: 'ld1117v33', name: 'LD1117V33 3.3V regulator', category: 'power', prefix: 'REG', defaultValue: '3.3V LDO', pkg: 'TO-220 (3 pins)', desc: 'Low-dropout regulator supplying steady 3.3V rail.' },
  { kind: 'vcc_rail', modelId: 'vcc-rail', name: '+5V Power Rail', category: 'power', prefix: '+5V', defaultValue: '5V', pkg: 'Rail Tie', desc: 'Fixed +5V DC bus reference node.' },
  { kind: 'ground', modelId: 'ground', name: 'Ground (0V)', category: 'power', prefix: 'GND', defaultValue: '0V', pkg: 'Ref Node 0', desc: 'Circuit zero-volt return reference (MNA Node 0).' },

  // Prototyping & test tools (6)
  { kind: 'breadboard', modelId: 'breadboard', name: 'Breadboard', category: 'instruments', prefix: 'BB', defaultValue: '400-pt', pkg: 'Solderless Grid', desc: 'Solderless prototyping board with power rails and tie columns.' },
  { kind: 'voltmeter', modelId: 'multimeter', name: 'Multimeter', category: 'instruments', prefix: 'DMM', defaultValue: 'Auto V/A/R', pkg: 'Digital DMM', desc: 'Handheld DC/AC RMS Voltmeter, Ammeter (250mA fuse), and Ohmmeter.' },
  { kind: 'function_gen', modelId: 'function-gen', name: 'Function generator', category: 'instruments', prefix: 'FG', defaultValue: '5V AC 60Hz', pkg: 'Signal Source', desc: 'Synthesizes adjustable sine/square AC test waveforms.' },
  { kind: 'oscilloscope', modelId: 'oscilloscope', name: 'Oscilloscope (Bench)', category: 'instruments', prefix: 'OSC', defaultValue: 'Ch1 Probe', pkg: 'Bench Scope', desc: 'Differential voltage probe driving the live timebase scope.' },
  { kind: 'header_8pin', modelId: 'header-8pin', name: '8-pin header', category: 'instruments', prefix: 'HDR', defaultValue: '1x8', pkg: '2.54mm Header', desc: 'Single-row 8-pin male interconnect header strip.' },
  { kind: 'usb_a', modelId: 'usb-a', name: 'USB A connector', category: 'instruments', prefix: 'USB', defaultValue: '5V USB', pkg: 'USB-A (4 pins)', desc: 'USB Type-A plug providing 5V VBUS and GND.' },

  // Boards & microcontrollers (4)
  { kind: 'arduino_uno', modelId: 'arduino', name: 'Arduino Uno R3', category: 'boards', prefix: 'UNO', defaultValue: 'ATmega328P', pkg: '16MHz AVR', desc: 'ATmega328P board executing 16 MHz instructions with live ADC & PWM.' },
  { kind: 'microbit', modelId: 'microbit', name: 'micro:bit', category: 'boards', prefix: 'MB', defaultValue: 'ARM Cortex', pkg: 'BBC micro:bit', desc: 'Pocket board with 5x5 LED matrix and 3.3V GPIO.' },
  { kind: 'microbit_breakout', modelId: 'microbit-breakout', name: 'micro:bit breakout', category: 'boards', prefix: 'MBB', defaultValue: 'Edge Adapter', pkg: 'Breakout', desc: 'Edge connector adapter exposing micro:bit rails.' },
  { kind: 'attiny', modelId: 'attiny', name: 'ATtiny85 MCU', category: 'boards', prefix: 'TINY', defaultValue: 'ATtiny85', pkg: 'DIP-8', desc: 'Compact 8-pin AVR microcontroller.', dip: { pins: 8, code: 'ATTINY85', sub: 'AVR MCU' } },

  // Semiconductors & ICs (14)
  { kind: 'opamp', modelId: 'ic-741', name: '741 op-amp', category: 'ics', prefix: 'U', defaultValue: 'LM741', pkg: 'DIP-8', desc: 'Classic general-purpose operational amplifier.', dip: { pins: 8, code: 'LM741', sub: 'OP-AMP', sym: 'opamp' } },
  { kind: 'timer_555', modelId: 'ic-555', name: '555 timer', category: 'ics', prefix: 'U', defaultValue: 'NE555', pkg: 'DIP-8', desc: 'Precision astable/monostable pulse timer IC.', dip: { pins: 8, code: 'NE555', sub: 'TIMER' } },
  { kind: 'ic_556', modelId: 'ic-556', name: '556 dual timer', category: 'ics', prefix: 'U', defaultValue: 'NE556', pkg: 'DIP-14', desc: 'Dual 555 timer circuit in a 14-pin package.', dip: { pins: 14, code: 'NE556', sub: 'DUAL TIMER' } },
  { kind: 'ic_lm339', modelId: 'ic-lm339', name: 'LM339 quad comparator', category: 'ics', prefix: 'U', defaultValue: 'LM339', pkg: 'DIP-14', desc: 'Quad open-collector voltage comparator IC.', dip: { pins: 14, code: 'LM339', sub: 'QUAD COMP', sym: 'opamp' } },
  { kind: 'ic_lm393', modelId: 'ic-lm393', name: 'LM393 dual comparator', category: 'ics', prefix: 'U', defaultValue: 'LM393', pkg: 'DIP-8', desc: 'Dual low-power open-collector comparator IC.', dip: { pins: 8, code: 'LM393', sub: 'DUAL COMP', sym: 'opamp' } },
  { kind: 'ic_4n35', modelId: 'ic-4n35', name: '4N35 optocoupler', category: 'ics', prefix: 'ISO', defaultValue: '4N35', pkg: 'DIP-6', desc: 'Optical isolator coupling an IR LED to a phototransistor.', dip: { pins: 6, code: '4N35', sub: 'OPTO' } },
  { kind: 'transistor', modelId: 'npn-bjt', name: 'NPN transistor (BJT)', category: 'ics', prefix: 'Q', defaultValue: '2N2222', pkg: 'TO-92', desc: 'NPN Ebers-Moll bipolar junction transistor.' },
  { kind: 'pnp_bjt', modelId: 'pnp-bjt', name: 'PNP transistor (BJT)', category: 'ics', prefix: 'Q', defaultValue: '2N2907', pkg: 'TO-92', desc: 'PNP high-side complementary bipolar junction transistor.' },
  { kind: 'mosfet', modelId: 'nmos', name: 'nMOS transistor (MOSFET)', category: 'ics', prefix: 'M', defaultValue: 'IRF540N', pkg: 'TO-220', desc: 'N-channel enhancement-mode Shichman-Hodges MOSFET.' },
  { kind: 'pmos', modelId: 'pmos', name: 'pMOS transistor (MOSFET)', category: 'ics', prefix: 'M', defaultValue: 'IRF9540', pkg: 'TO-220', desc: 'P-channel enhancement-mode high-side power MOSFET.' },
  { kind: 'tip120', modelId: 'tip120', name: 'TIP120 Darlington NPN', category: 'ics', prefix: 'Q', defaultValue: 'TIP120', pkg: 'TO-220', desc: 'High-gain Darlington pair capable of driving high-current loads.' },
  { kind: 'relay', modelId: 'relay-spdt', name: 'Relay SPDT', category: 'ics', prefix: 'K', defaultValue: '5V SPDT', pkg: 'Relay Cube (5-pin)', desc: 'Electromechanical SPDT switch isolating coil and load.' },
  { kind: 'relay_dpdt', modelId: 'relay-dpdt', name: 'Relay DPDT', category: 'ics', prefix: 'K', defaultValue: '5V DPDT', pkg: 'Dual-Pole Relay', desc: 'Double-pole double-throw electromechanical relay.' },
  { kind: 'l293d', modelId: 'l293d', name: 'L293D H-bridge driver', category: 'ics', prefix: 'U', defaultValue: 'L293D', pkg: 'DIP-16', desc: 'Quadruple half-H driver controlling DC motors bidirectionally.', dip: { pins: 16, code: 'L293D', sub: 'H-BRIDGE' } },

  // Logic gates & digital ICs (22)
  { kind: 'ic_74hc00', modelId: '74hc00', name: '74HC00 - quad NAND', category: 'logic', prefix: 'U', defaultValue: '74HC00', pkg: 'DIP-14 CMOS', desc: 'Four independent 2-input NAND gates.', dip: { pins: 14, code: '74HC00', sub: 'QUAD NAND', sym: 'nand' } },
  { kind: 'ic_74hc02', modelId: '74hc02', name: '74HC02 - quad NOR', category: 'logic', prefix: 'U', defaultValue: '74HC02', pkg: 'DIP-14 CMOS', desc: 'Four independent 2-input NOR gates.', dip: { pins: 14, code: '74HC02', sub: 'QUAD NOR', sym: 'nor' } },
  { kind: 'ic_74hc08', modelId: '74hc08', name: '74HC08 - quad AND', category: 'logic', prefix: 'U', defaultValue: '74HC08', pkg: 'DIP-14 CMOS', desc: 'Four independent 2-input AND gates.', dip: { pins: 14, code: '74HC08', sub: 'QUAD AND', sym: 'and' } },
  { kind: 'ic_74hc32', modelId: '74hc32', name: '74HC32 - quad OR', category: 'logic', prefix: 'U', defaultValue: '74HC32', pkg: 'DIP-14 CMOS', desc: 'Four independent 2-input OR gates.', dip: { pins: 14, code: '74HC32', sub: 'QUAD OR', sym: 'or' } },
  { kind: 'ic_74hc86', modelId: '74hc86', name: '74HC86 - quad XOR', category: 'logic', prefix: 'U', defaultValue: '74HC86', pkg: 'DIP-14 CMOS', desc: 'Four independent 2-input exclusive-OR gates.', dip: { pins: 14, code: '74HC86', sub: 'QUAD XOR', sym: 'xor' } },
  { kind: 'ic_74hc04', modelId: '74hc04', name: '74HC04 - hex inverter', category: 'logic', prefix: 'U', defaultValue: '74HC04', pkg: 'DIP-14 CMOS', desc: 'Six independent NOT inverter gates.', dip: { pins: 14, code: '74HC04', sub: 'HEX NOT', sym: 'not' } },
  { kind: 'ic_74hc14', modelId: '74hc14', name: '74HC14 - Schmitt NOT', category: 'logic', prefix: 'U', defaultValue: '74HC14', pkg: 'DIP-14 CMOS', desc: 'Six inverting Schmitt-trigger gates with hysteresis.', dip: { pins: 14, code: '74HC14', sub: 'SCHMITT NOT', sym: 'schmitt' } },
  { kind: 'ic_74hc132', modelId: '74hc132', name: '74HC132 - Schmitt NAND', category: 'logic', prefix: 'U', defaultValue: '74HC132', pkg: 'DIP-14 CMOS', desc: 'Four 2-input NAND gates with Schmitt-trigger inputs.', dip: { pins: 14, code: '74HC132', sub: 'SCHMITT NAND', sym: 'nand' } },
  { kind: 'ic_74hc10', modelId: '74hc10', name: '74HC10 - triple 3-in NAND', category: 'logic', prefix: 'U', defaultValue: '74HC10', pkg: 'DIP-14 CMOS', desc: 'Three independent 3-input NAND gates.', dip: { pins: 14, code: '74HC10', sub: '3x3 NAND', sym: 'nand' } },
  { kind: 'ic_74hc11', modelId: '74hc11', name: '74HC11 - triple 3-in AND', category: 'logic', prefix: 'U', defaultValue: '74HC11', pkg: 'DIP-14 CMOS', desc: 'Three independent 3-input AND gates.', dip: { pins: 14, code: '74HC11', sub: '3x3 AND', sym: 'and' } },
  { kind: 'ic_74hc27', modelId: '74hc27', name: '74HC27 - triple 3-in NOR', category: 'logic', prefix: 'U', defaultValue: '74HC27', pkg: 'DIP-14 CMOS', desc: 'Three independent 3-input NOR gates.', dip: { pins: 14, code: '74HC27', sub: '3x3 NOR', sym: 'nor' } },
  { kind: 'ic_74hc20', modelId: '74hc20', name: '74HC20 - dual 4-in NAND', category: 'logic', prefix: 'U', defaultValue: '74HC20', pkg: 'DIP-14 CMOS', desc: 'Two independent 4-input NAND gates.', dip: { pins: 14, code: '74HC20', sub: '2x4 NAND', sym: 'nand' } },
  { kind: 'ic_74hc21', modelId: '74hc21', name: '74HC21 - dual 4-in AND', category: 'logic', prefix: 'U', defaultValue: '74HC21', pkg: 'DIP-14 CMOS', desc: 'Two independent 4-input AND gates.', dip: { pins: 14, code: '74HC21', sub: '2x4 AND', sym: 'and' } },
  { kind: 'ic_74hc73', modelId: '74hc73', name: '74HC73 - dual JK flip-flop', category: 'logic', prefix: 'U', defaultValue: '74HC73', pkg: 'DIP-14 Seq', desc: 'Dual negative-edge-triggered J-K flip-flop with reset.', dip: { pins: 14, code: '74HC73', sub: 'DUAL JK FF', sym: 'ff' } },
  { kind: 'ic_74hc74', modelId: '74hc74', name: '74HC74 - dual D flip-flop', category: 'logic', prefix: 'U', defaultValue: '74HC74', pkg: 'DIP-14 Seq', desc: 'Dual positive-edge-triggered D flip-flop.', dip: { pins: 14, code: '74HC74', sub: 'DUAL D FF', sym: 'ff' } },
  { kind: 'ic_74hc75', modelId: '74hc75', name: '74HC75 - 4-bit latch', category: 'logic', prefix: 'U', defaultValue: '74HC75', pkg: 'DIP-16 Seq', desc: '4-bit bistable transparent D-type data latch.', dip: { pins: 16, code: '74HC75', sub: '4-BIT LATCH', sym: 'reg' } },
  { kind: 'ic_74hc93', modelId: '74hc93', name: '74HC93 - 4-bit counter', category: 'logic', prefix: 'U', defaultValue: '74HC93', pkg: 'DIP-14 Counter', desc: '4-bit asynchronous binary ripple counter.', dip: { pins: 14, code: '74HC93', sub: '4-BIT CNT', sym: 'cnt' } },
  { kind: 'ic_74hc283', modelId: '74hc283', name: '74HC283 - 4-bit adder', category: 'logic', prefix: 'U', defaultValue: '74HC283', pkg: 'DIP-16 Math', desc: '4-bit binary full adder with fast carry lookahead.', dip: { pins: 16, code: '74HC283', sub: '4-BIT ADD', sym: 'add' } },
  { kind: 'ic_74hc595', modelId: '74hc595', name: '74HC595 - 8-bit shift reg', category: 'logic', prefix: 'U', defaultValue: '74HC595', pkg: 'DIP-16 SIPO', desc: 'Serial-in, parallel-out 8-bit shift register.', dip: { pins: 16, code: '74HC595', sub: '8-BIT SIPO', sym: 'reg' } },
  { kind: 'ic_74hc4017', modelId: '74hc4017', name: '74HC4017 - decade counter', category: 'logic', prefix: 'U', defaultValue: '74HC4017', pkg: 'DIP-16 Counter', desc: '5-stage Johnson decade counter with 10 decoded outputs.', dip: { pins: 16, code: '74HC4017', sub: 'DECADE CNT', sym: 'cnt' } },
  { kind: 'ic_cd4511', modelId: 'cd4511', name: 'CD4511 - 7-seg decoder', category: 'logic', prefix: 'U', defaultValue: 'CD4511', pkg: 'DIP-16 BCD', desc: 'BCD-to-7-segment latch, decoder, and display driver.', dip: { pins: 16, code: 'CD4511', sub: 'BCD -> 7SEG', sym: 'seg' } },
  { kind: 'ic_pcf8574', modelId: 'pcf8574', name: 'PCF8574 - I2C expander', category: 'logic', prefix: 'U', defaultValue: 'PCF8574', pkg: 'DIP-16 I2C', desc: 'Remote 8-bit quasi-bidirectional I/O expander over I2C.', dip: { pins: 16, code: 'PCF8574', sub: 'I2C 8-GPIO', sym: 'i2c' } },
];

const CATALOG_MAP = new Map<ComponentKind, ComponentCatalogItem>(
  COMPONENT_CATALOG.map((item) => [item.kind, item])
);

export function getCatalogItem(kind: ComponentKind): ComponentCatalogItem | undefined {
  return CATALOG_MAP.get(kind);
}

/** Resolves any fuzzy name, Tinkercad id, or prefix to a ComponentKind */
export function resolveComponentKindFuzzy(raw: string): ComponentKind | undefined {
  const low = raw.trim().toLowerCase();
  if (!low) return undefined;
  if (CATALOG_MAP.has(low as ComponentKind)) return low as ComponentKind;
  const underscored = low.replace(/[-\s]+/g, '_') as ComponentKind;
  if (CATALOG_MAP.has(underscored)) return underscored;

  const exact = COMPONENT_CATALOG.find(
    (c) =>
      c.modelId.toLowerCase() === low ||
      c.name.toLowerCase() === low ||
      c.dip?.code?.toLowerCase() === low
  );
  if (exact) return exact.kind;

  // Prefer longest / most specific match so suffixes like "-i2c", "-dpdt", "-breakout" win over shorter prefixes
  const sorted = [...COMPONENT_CATALOG].sort((a, b) => b.modelId.length - a.modelId.length);
  const partial = sorted.find(
    (c) =>
      c.name.toLowerCase().includes(low) ||
      low.includes(c.modelId.toLowerCase()) ||
      low.replace(/[-\s]+/g, '_').includes(c.kind)
  );
  return partial?.kind;
}

export function getCatalogPins(kind: ComponentKind): CatalogPinSpec[] {
  switch (kind) {
    case 'ground':
      return [{ x: 0, y: -20, name: 'GND (0V)' }];
    case 'vcc_rail':
      return [{ x: 0, y: 20, name: '+5V Rail' }];
    case 'voltage':
    case 'battery_9v':
    case 'battery_1v5_array':
    case 'coin_cell':
    case 'solar_cell':
    case 'potato_battery':
    case 'lemon_battery':
    case 'power_supply':
    case 'function_gen':
      return [
        { x: 0, y: -40, name: '+ Positive' },
        { x: 0, y: 40, name: '- Negative' },
      ];
    case 'potentiometer':
      return [
        { x: -40, y: 0, name: 'Term A' },
        { x: 0, y: 30, name: 'Wiper' },
        { x: 40, y: 0, name: 'Term B' },
      ];
    case 'slide_switch':
      return [
        { x: -40, y: 0, name: 'Throw A' },
        { x: 0, y: 30, name: 'Common' },
        { x: 40, y: 0, name: 'Throw B' },
      ];
    case 'servo':
      return [
        { x: -40, y: 0, name: 'GND' },
        { x: 0, y: 30, name: 'VCC' },
        { x: 40, y: 0, name: 'Signal' },
      ];
    case 'temp_sensor':
      return [
        { x: -40, y: 0, name: 'VCC' },
        { x: 0, y: 30, name: 'Vout' },
        { x: 40, y: 0, name: 'GND' },
      ];
    case 'lm7805':
    case 'ld1117v33':
      return [
        { x: -40, y: 0, name: 'VIN' },
        { x: 0, y: 30, name: 'GND' },
        { x: 40, y: 0, name: 'VOUT' },
      ];
    case 'ultrasonic_3':
    case 'ir_sensor':
    case 'pir_sensor':
    case 'soil_moisture':
    case 'neopixel':
      return [
        { x: -40, y: 0, name: 'VCC' },
        { x: 0, y: 30, name: 'SIG' },
        { x: 40, y: 0, name: 'GND' },
      ];
    case 'rgb_led':
      return [
        { x: -30, y: 30, name: 'Red' },
        { x: -10, y: 30, name: 'GND' },
        { x: 10, y: 30, name: 'Green' },
        { x: 30, y: 30, name: 'Blue' },
      ];
    case 'ultrasonic':
      return [
        { x: -30, y: 30, name: 'VCC' },
        { x: -10, y: 30, name: 'Trig' },
        { x: 10, y: 30, name: 'Echo' },
        { x: 30, y: 30, name: 'GND' },
      ];
    case 'lcd_16x2_i2c':
    case 'seven_seg_clock':
    case 'usb_a':
      return [
        { x: -30, y: 30, name: kind === 'usb_a' ? 'VBUS (+5V)' : 'GND' },
        { x: -10, y: 30, name: kind === 'usb_a' ? 'D-' : 'VCC' },
        { x: 10, y: 30, name: kind === 'usb_a' ? 'D+' : 'SDA' },
        { x: 30, y: 30, name: kind === 'usb_a' ? 'GND' : 'SCL' },
      ];
    case 'relay':
    case 'relay_dpdt':
      return [
        { x: -30, y: 30, name: 'Coil +' },
        { x: -10, y: 30, name: 'Coil -' },
        { x: 10, y: 30, name: 'COM' },
        { x: 30, y: 30, name: 'NO' },
      ];
    case 'transistor':
    case 'pnp_bjt':
    case 'tip120':
      return [
        { x: -40, y: 0, name: 'Base (B)' },
        { x: 20, y: -40, name: 'Collector (C)' },
        { x: 20, y: 40, name: 'Emitter (E)' },
      ];
    case 'mosfet':
    case 'pmos':
      return [
        { x: -40, y: 0, name: 'Gate (G)' },
        { x: 20, y: -40, name: 'Drain (D)' },
        { x: 20, y: 40, name: 'Source (S)' },
      ];
    case 'opamp':
      return [
        { x: -40, y: -15, name: '- Inverting' },
        { x: -40, y: 15, name: '+ Non-Inv' },
        { x: 40, y: 0, name: 'Output' },
      ];
    case 'arduino_uno':
      return [
        { x: -40, y: -30, name: '5V' },
        { x: -40, y: -10, name: 'GND' },
        { x: -40, y: 10, name: 'A0' },
        { x: -40, y: 30, name: 'A1' },
        { x: 40, y: -30, name: 'D2' },
        { x: 40, y: -10, name: 'D3' },
        { x: 40, y: 10, name: 'D9 PWM' },
        { x: 40, y: 30, name: 'D13 LED' },
      ];
    case 'microbit':
    case 'microbit_breakout':
      return [
        { x: -40, y: -30, name: '3.3V' },
        { x: -40, y: -10, name: 'GND' },
        { x: -40, y: 10, name: 'P0' },
        { x: -40, y: 30, name: 'P1' },
        { x: 40, y: -30, name: 'P2' },
        { x: 40, y: -10, name: 'P8' },
        { x: 40, y: 10, name: 'SDA' },
        { x: 40, y: 30, name: 'SCL' },
      ];
    case 'timer_555':
      return [
        { x: -40, y: -30, name: 'GND' },
        { x: -40, y: -10, name: 'TRIG' },
        { x: -40, y: 10, name: 'OUT' },
        { x: -40, y: 30, name: 'RESET' },
        { x: 40, y: -30, name: 'CTRL' },
        { x: 40, y: -10, name: 'THRES' },
        { x: 40, y: 10, name: 'DISCH' },
        { x: 40, y: 30, name: 'VCC' },
      ];
    case 'attiny':
    case 'ic_lm393':
      return [
        { x: -40, y: -30, name: 'Pin 1' },
        { x: -40, y: -10, name: 'Pin 2' },
        { x: -40, y: 10, name: 'Pin 3' },
        { x: -40, y: 30, name: 'GND' },
        { x: 40, y: -30, name: 'Pin 5' },
        { x: 40, y: -10, name: 'Pin 6' },
        { x: 40, y: 10, name: 'Pin 7' },
        { x: 40, y: 30, name: 'VCC' },
      ];
    case 'ic_4n35':
      return [
        { x: -40, y: -20, name: 'LED Anode' },
        { x: -40, y: 0, name: 'LED Cathode' },
        { x: -40, y: 20, name: 'NC' },
        { x: 40, y: 20, name: 'Emitter' },
        { x: 40, y: 0, name: 'Collector' },
        { x: 40, y: -20, name: 'Base' },
      ];
    case 'gas_sensor':
      return [
        { x: -40, y: -20, name: 'VCC' },
        { x: -40, y: 0, name: 'GND' },
        { x: -40, y: 20, name: 'AOUT' },
        { x: 40, y: 20, name: 'DOUT' },
      ];
    case 'dip_switch':
    case 'keypad_4x4':
    case 'seven_seg':
    case 'lcd_16x2':
    case 'header_8pin':
    case 'dc_motor_encoder':
    case 'l293d':
    case 'ic_556':
    case 'ic_lm339':
    case 'ic_74hc00':
    case 'ic_74hc02':
    case 'ic_74hc08':
    case 'ic_74hc32':
    case 'ic_74hc86':
    case 'ic_74hc04':
    case 'ic_74hc14':
    case 'ic_74hc132':
    case 'ic_74hc10':
    case 'ic_74hc11':
    case 'ic_74hc27':
    case 'ic_74hc20':
    case 'ic_74hc21':
    case 'ic_74hc73':
    case 'ic_74hc74':
    case 'ic_74hc75':
    case 'ic_74hc93':
    case 'ic_74hc283':
    case 'ic_74hc595':
    case 'ic_74hc4017':
    case 'ic_cd4511':
    case 'ic_pcf8574':
      return [
        { x: -40, y: -30, name: 'In A1 / P1' },
        { x: -40, y: -10, name: 'In B1 / P2' },
        { x: -40, y: 10, name: 'Out Y1 / P3' },
        { x: -40, y: 30, name: 'GND' },
        { x: 40, y: -30, name: 'Out Y2 / P5' },
        { x: 40, y: -10, name: 'In B2 / P6' },
        { x: 40, y: 10, name: 'In A2 / P7' },
        { x: 40, y: 30, name: 'VCC' },
      ];
    case 'led':
    case 'diode':
    case 'zener_diode':
      return [
        { x: -40, y: 0, name: '+ Anode' },
        { x: 40, y: 0, name: '- Cathode' },
      ];
    case 'voltmeter':
    case 'oscilloscope':
      return [
        { x: -40, y: 0, name: '+ Probe (Red)' },
        { x: 40, y: 0, name: '- COM (Black)' },
      ];
    default:
      return [
        { x: -40, y: 0, name: 'Pin 1' },
        { x: 40, y: 0, name: 'Pin 2' },
      ];
  }
}

export function getCatalogPinName(kind: ComponentKind, pinIdx: number): string {
  const pins = getCatalogPins(kind);
  return pins[pinIdx]?.name || `Pin ${pinIdx + 1}`;
}
