import assert from 'node:assert/strict'
import {
  adoptLegacyCleaningNote,
  bayCardLabel,
  LEGACY_CLEANING_NOTE_PREFIX,
  parseSelectableField,
  serializeSelectableField,
  symptomPresetsFor,
  testMethodPresetsFor,
  toggleRepairWorkPreset,
  toggleSymptomPreset,
  toggleTestMethodPreset,
  validateRefurbishmentCompletion,
} from './refurbishment-report'

function testLegacyCommaSymptom() {
  const legacy = 'Not draining, Leaking'
  const parsed = parseSelectableField(legacy, symptomPresetsFor('Washer'))
  assert.equal(parsed.selectedPresets.length, 0)
  assert.deepEqual(parsed.customLines, [legacy])
  const roundTrip = serializeSelectableField(
    parsed.selectedPresets,
    parsed.customLines,
    symptomPresetsFor('Washer'),
  )
  assert.equal(roundTrip, legacy)
}

function testMultilinePreservesUnknownLines() {
  const stored = 'Not draining\nMystery custom line\nLeaking'
  const parsed = parseSelectableField(stored, symptomPresetsFor('Washer'))
  assert.deepEqual(parsed.selectedPresets, ['Not draining', 'Leaking'])
  assert.deepEqual(parsed.customLines, ['Mystery custom line'])
}

function testLegacyCleaningAdoptedOnce() {
  const adopted = adoptLegacyCleaningNote(
    'Cleared obstruction',
    'Lint trap wiped',
    'cleaned',
  )
  assert(adopted?.includes(`${LEGACY_CLEANING_NOTE_PREFIX}Lint trap wiped`))
  const again = adoptLegacyCleaningNote(adopted, 'Lint trap wiped', 'cleaned')
  assert.equal(again, adopted)
}

function testSymptomContradictionToggles() {
  let selected = toggleSymptomPreset([], 'Not draining', 'Washer')
  selected = toggleSymptomPreset(selected, 'No fault found', 'Washer')
  assert.deepEqual(selected, ['No fault found'])
  selected = toggleSymptomPreset(selected, 'Leaking', 'Washer')
  assert.deepEqual(selected, ['Leaking'])
  assert(!selected.includes('No fault found'))
}

function testRepairContradictionToggles() {
  let selected = toggleRepairWorkPreset([], 'Replaced part')
  selected = toggleRepairWorkPreset(selected, 'No repair needed')
  assert.deepEqual(selected, ['No repair needed'])
  selected = toggleRepairWorkPreset(selected, 'Cleaned')
  assert.deepEqual(selected, ['Cleaned'])
  assert(!selected.includes('No repair needed'))
}

function testDeselectionAndEmpty() {
  let selected = toggleSymptomPreset([], 'Noise', 'Dryer')
  selected = toggleSymptomPreset(selected, 'Noise', 'Dryer')
  assert.deepEqual(selected, [])
  assert.equal(
    serializeSelectableField(selected, [], symptomPresetsFor('Dryer')),
    null,
  )
}

function testWasherAndDryerPresetSets() {
  assert(symptomPresetsFor('Washer').includes('Not draining'))
  assert(!symptomPresetsFor('Washer').includes('No heat'))
  assert(symptomPresetsFor('Dryer').includes('No heat'))
  assert(testMethodPresetsFor('Washer').includes('Drain/spin'))
  assert(testMethodPresetsFor('Dryer').includes('Heat cycle'))
}

function testCustomTestMethodRoundTrip() {
  const custom = 'Spun drum by hand'
  const selected = toggleTestMethodPreset([], 'Full cycle', 'Dryer')
  const stored = serializeSelectableField(
    selected,
    [custom],
    testMethodPresetsFor('Dryer'),
  )
  assert.equal(stored, `Full cycle\n${custom}`)
}

function testCompletionValidation() {
  const pass = validateRefurbishmentCompletion({
    test_mode_used: 'Full cycle',
    test_outcome: 'passed',
    cleaning_status: 'cleaned',
  })
  assert.equal(pass.ok, true)

  const nullOutcome = validateRefurbishmentCompletion({
    test_mode_used: 'Full cycle',
    test_outcome: null,
    cleaning_status: 'cleaned',
  })
  assert.equal(nullOutcome.ok, false)
  assert(nullOutcome.reasons.includes('Test result must be Passed.'))

  const failed = validateRefurbishmentCompletion({
    test_mode_used: 'Full cycle',
    test_outcome: 'failed',
    cleaning_status: 'cleaned',
  })
  assert.equal(failed.ok, false)
  assert(failed.reasons.includes('Test result must be Passed.'))

  const pendingCleaning = validateRefurbishmentCompletion({
    test_mode_used: 'Full cycle',
    test_outcome: 'passed',
    cleaning_status: 'pending',
  })
  assert.equal(pendingCleaning.ok, false)
  assert(
    pendingCleaning.reasons.includes(
      'Mark cleaning as Cleaned or Not needed.',
    ),
  )

  const blankMethod = validateRefurbishmentCompletion({
    test_mode_used: '   ',
    test_outcome: 'passed',
    cleaning_status: 'not_needed',
  })
  assert.equal(blankMethod.ok, false)
  assert(blankMethod.reasons.includes('Choose a test method.'))

  const notTestedMethod = validateRefurbishmentCompletion({
    test_mode_used: 'Not tested',
    test_outcome: 'passed',
    cleaning_status: 'cleaned',
  })
  assert.equal(notTestedMethod.ok, false)
  assert(notTestedMethod.reasons.includes('Choose a test method.'))
}

function testBayCardLabel() {
  assert.equal(bayCardLabel('diagnostic', null), 'In progress')
  assert.equal(bayCardLabel('repair', 'failed'), 'Needs attention')
  assert.equal(bayCardLabel('completed', 'failed'), 'Completed')
  assert.equal(bayCardLabel('staging', 'failed'), 'Staging')
}

testLegacyCommaSymptom()
testMultilinePreservesUnknownLines()
testLegacyCleaningAdoptedOnce()
testSymptomContradictionToggles()
testRepairContradictionToggles()
testDeselectionAndEmpty()
testWasherAndDryerPresetSets()
testCustomTestMethodRoundTrip()
testCompletionValidation()
testBayCardLabel()

console.log('refurbishment-report.check.ts: all assertions passed')