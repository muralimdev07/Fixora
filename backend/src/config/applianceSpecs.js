export const APPLIANCE_IDS = [
  'washing_machine',
  'refrigerator',
  'air_conditioner',
  'television',
  'other_appliance',
];

export const APPLIANCE_SPECS = {
  washing_machine: {
    id: 'washing_machine',
    displayName: 'Washing Machine',
    symptoms: [
      'Machine not starting',
      'Water not draining',
      'Drum not spinning',
      'Unusual noise',
      'Water leakage',
      'Excessive vibration',
      'Other problem',
    ],
    faultCategories: [
      'door_seal_damage',
      'water_leakage',
      'drain_hose_or_filter_issue',
      'drum_or_mechanical_obstruction',
      'control_panel_error_or_power',
      'cabinet_or_rust_damage',
      'normal_condition',
      'uncertain',
      'unrelated_image',
    ],
    promptGuidance: `Appliance Focus: Washing Machine (front-load or top-load).
- Inspect visible exterior areas: rubber door gasket/boot seal, glass door & latch, cabinet panels, rust/corrosion, control panel/error codes, detergent drawer, lower filter access flap, inlet/drain hoses, and floor pooling/wet streaks.
- Hidden internal components you MUST NEVER claim as visually confirmed from an external image: internal drive motor windings, main PCB control board failure, sealed drum bearings, internal drain pump impeller failure, or concealed heating element failure.`,
    audioGuidance: `Acoustic Focus (Supporting Evidence Only):
- Listen for rhythmic knocking/banging during spin, high-pitched whining/grinding, drain pump buzzing/gurgling, or repeated clicking without startup.
- Treat sound strictly as supporting context—NEVER claim drum bearings, motor windings, or internal drain pumps are confirmed failed from audio alone.`,
  },
  refrigerator: {
    id: 'refrigerator',
    displayName: 'Refrigerator',
    symptoms: [
      'Not cooling properly',
      'Freezer too icy / frost buildup',
      'Water leaking inside or on floor',
      'Door not sealing tightly',
      'Unusual compressor or fan noise',
      'Unit not turning on',
      'Other problem',
    ],
    faultCategories: [
      'door_gasket_seal_damage',
      'excessive_frost_or_ice_buildup',
      'water_leakage_or_drain_overflow',
      'condenser_coil_dust_or_obstruction',
      'door_hinge_or_alignment_issue',
      'cabinet_rust_or_physical_damage',
      'power_cord_or_display_error',
      'normal_condition',
      'uncertain',
      'unrelated_image',
    ],
    promptGuidance: `Appliance Focus: Refrigerator / Freezer.
- Inspect visible exterior/interior areas shown: rubber door gasket tears/gaps/mold, excessive frost or ice buildup on evaporator vents/freezer walls, water pooling inside crisper/floor, dirty or blocked rear/bottom condenser coils, bent hinges/misaligned doors, digital error codes, or damaged power cord.
- Hidden internal components you MUST NEVER claim as visually confirmed from an external image: sealed compressor failure, refrigerant gas leak/low Freon charge, hidden defrost heater failure, internal thermostat/thermistor failure, or sealed evaporator fan motor failure.
- Safety note: Never instruct users to puncture frost/ice with sharp tools or tamper with sealed refrigerant tubing.`,
    audioGuidance: `Acoustic Focus (Supporting Evidence Only):
- Listen for repeated compressor start-relay clicking/buzzing, loud fan scraping/rattling, metallic knocking, or unusual humming cycles.
- Treat sound strictly as supporting context—NEVER claim sealed compressor, start relay, or internal evaporator fan failure is confirmed from audio alone.`,
  },
  air_conditioner: {
    id: 'air_conditioner',
    displayName: 'Air Conditioner',
    symptoms: [
      'Not cooling / warm air',
      'Weak airflow',
      'Water dripping from indoor unit',
      'Ice formation on coils or pipes',
      'Unusual noise or vibration',
      'Foul odor',
      'Unit not starting / error code',
      'Other problem',
    ],
    faultCategories: [
      'dirty_or_clogged_air_filter',
      'coil_or_pipe_icing',
      'bent_fins_or_coil_corrosion',
      'condensate_water_leakage',
      'airflow_vent_or_fan_obstruction',
      'control_display_error_or_cord_damage',
      'normal_condition',
      'uncertain',
      'unrelated_image',
    ],
    promptGuidance: `Appliance Focus: Air Conditioner (split indoor unit, outdoor condenser unit, or window AC).
- Inspect visible areas: clogged/dusty mesh air filters, ice/frost on evaporator coils or refrigerant copper lines, bent or corroded aluminum fins, water dripping/stains below the indoor unit or drain pipe, debris blocking the outdoor fan/grille, louver obstruction, burnt plug/cord, or display error codes.
- Hidden internal components you MUST NEVER claim as visually confirmed from an external image: refrigerant charge level/pinhole leak, internal compressor burnout, failed start/run capacitor, indoor blower motor winding failure, or inverter PCB failure.
- Safety note: High-voltage capacitors and pressurized refrigerant lines require a certified HVAC technician.`,
    audioGuidance: `Acoustic Focus (Supporting Evidence Only):
- Listen for indoor blower rattling/squealing, air-restriction whistling, water gurgling, or outdoor fan/compressor humming and buzzing.
- Treat sound strictly as supporting context—NEVER claim internal capacitors, fan motor windings, or sealed compressors are confirmed failed from audio alone.`,
  },
  television: {
    id: 'television',
    displayName: 'Television',
    symptoms: [
      'No display / black screen',
      'Cracked or shattered screen',
      'Lines or dead pixels on screen',
      'Dim or flickering picture',
      'No power / blinking standby LED',
      'Distorted colors or image',
      'No sound',
      'Other problem',
    ],
    faultCategories: [
      'cracked_or_shattered_display_panel',
      'vertical_or_horizontal_display_lines',
      'backlight_dimming_or_uneven_glow',
      'dead_pixels_or_burn_in',
      'port_or_power_cord_damage',
      'standby_led_or_power_indicator',
      'housing_or_stand_damage',
      'normal_condition',
      'uncertain',
      'unrelated_image',
    ],
    promptGuidance: `Appliance Focus: Television (LED, LCD, QLED, or OLED).
- Inspect visible areas: cracked/spiderwebbed LCD/OLED glass panel, vertical or horizontal colored/black lines, dark patches or uneven backlight bleed, dead pixel clusters or burn-in artifacts, damaged HDMI/power ports, frayed power cord, loose stand, or standby LED blink pattern if visible.
- Hidden internal components you MUST NEVER claim as visually confirmed from an external image: mainboard failure, T-Con board failure, internal power supply board (PSU) capacitors, or internal LED driver IC failure.
- Safety note: Never instruct users to open the rear TV housing due to high-voltage power supply capacitors and fragile glass panels.`,
    audioGuidance: `Acoustic Focus (Supporting Evidence Only):
- Listen for repeated standby relay clicking, high-pitched power-supply coil whine/buzzing, speaker distortion/crackling, or audio dropout.
- Treat sound strictly as supporting context—NEVER claim PSU capacitors, mainboard, or internal speaker hardware are confirmed failed from audio alone.`,
  },
  other_appliance: {
    id: 'other_appliance',
    displayName: 'Other Household Appliance',
    isGeneralMode: true,
    symptoms: [
      'Not turning on / no power',
      'Not heating / not cooling properly',
      'Unusual noise or vibration',
      'Water or liquid leakage',
      'Error code or blinking light',
      'Sparks, smoke, or burning smell',
      'Physical or exterior damage',
      'Other problem',
    ],
    faultCategories: [
      'power_cord_or_control_issue',
      'heating_or_cooling_issue',
      'mechanical_or_motor_obstruction',
      'leakage_or_seal_damage',
      'filter_vent_or_blockage',
      'display_or_sensor_error',
      'exterior_or_physical_damage',
      'normal_condition',
      'uncertain',
      'unrelated_image',
    ],
    promptGuidance: `Appliance Focus: Universal Household Appliance Identification & Inspection (such as microwave oven, mixer grinder, blender, dishwasher, water purifier / RO, induction stove, toaster, electric kettle, fan, vacuum cleaner, water heater/geyser, or similar household electrical appliance).
- First visually identify the exact appliance shown across the uploaded photo(s) (plus any user-supplied appliance name) and report it clearly in appliance_type (e.g., "microwave_oven", "mixer_grinder", "dishwasher", "water_purifier", "induction_stove"). If you cannot reliably tell what appliance it is, set appliance_type = "uncertain" and detected_appliance_id = "uncertain" and ask the user for the appliance name and clearer full-unit photos.
- Inspect visible exterior areas: power cord/plug scorch marks or fraying, control buttons/touchpad/display error codes, door latches/seals/hinges, exterior cracks/dents, burnt vents, loose blades/jars, filter cartridges, water leaks/residue, or cracked cooktop glass.
- Hidden internal components you MUST NEVER claim as visually confirmed from exterior photos alone: microwave magnetron or high-voltage capacitor failure, induction IGBT/coil failure, internal motor windings, sealed heating elements, hidden PCB control boards, or internal solenoid/pump failures.
- Safety note: Never instruct users to open sealed microwave housings, touch high-voltage capacitors, bypass door safety interlocks, touch sharp blades while plugged in, or operate appliances with cracked induction glass or leaking pressurized/heated water.`,
    audioGuidance: `Acoustic Focus (Supporting Evidence Only):
- Listen for grinding/bearing scrape, electrical arcing/buzzing, repeated relay clicking, abnormal hum, or pump/fan rattle.
- Treat sound strictly as supporting context—NEVER claim concealed motors, heating coils, magnetrons, pumps, or PCBs are confirmed failed from audio alone.`,
  },
};

export function getApplianceSpec(applianceType = 'washing_machine') {
  return APPLIANCE_SPECS[applianceType] || null;
}
