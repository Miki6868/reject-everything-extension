// Which button labels the engine recognises. Run: node tests/labels.js
const assert = require('assert');
require('../extension/src/engine.js');
const { kinds } = globalThis.RejectEngine;
const expect = {
  save: ['Confirm Options', 'Confirm My Choices', 'Confirm choices', 'Save Preferences', 'Save my cookie settings',
    'Save & Exit', 'Save and close', 'Submit preferences', 'Apply changes', 'Update my privacy choices', 'Allow selection'],
  reject: ['Reject All', 'Reject all cookies', 'Reject non-essential cookies', 'Decline optional cookies', 'Reject All & Close',
    'Only necessary', 'Essential Cookies Only', 'Use necessary cookies only', 'Allow essential cookies only',
    'Strictly necessary only', 'Continue without accepting'],
  settings: ['Manage Cookies', 'Manage cookie preferences', 'Show Purposes', 'Customise my choices', 'Cookie settings', 'Manage options']
};
for (const [kind, labels] of Object.entries(expect)) {
  for (const l of labels) assert(kinds(l)[kind] && !kinds(l).never, `${l} should be ${kind}`);
}
// Nothing here may be pressed as a save or a reject.
for (const l of ['Accept All', 'Accept and continue', 'Allow All', 'Confirm All', 'Select all', 'I agree', 'Save and accept',
  'Consent', 'OK', 'Allow cookies', 'Reject and subscribe', 'Confirm your age', 'Cookie Policy', 'Cookies Details']) {
  const k = kinds(l);
  assert(k.never || (!k.save && !k.reject), `${l} must not be pressed`);
}
console.log('LABEL CHECKS PASSED');
