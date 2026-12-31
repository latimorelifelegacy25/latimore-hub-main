import assert from 'node:assert/strict'
import test from 'node:test'
import { booking, guideTopic, steps } from '../components/legacyGuide'

test('every choice resolves and every topic has a path back to human help', () => {
  for (const step of Object.values(steps)) {
    assert.ok(step.answer && step.next.length)
    for (const key of step.next) assert.ok(Object.hasOwn(steps, key), key)
  }
  assert.ok(steps.family.next.includes('mortgage'))
  assert.ok(steps.other.next.includes('contact'))
  assert.equal(booking, 'https://www.latimorelifelegacy.com/book')
})

test('typed questions follow the same guide and booking takes priority', () => {
  for (const [question, topic] of [
    ['How can I book a meeting with Jackson?', 'book'],
    ['When can I schedule a mortgage consultation?', 'book'],
    ['What if I have a mortgage?', 'mortgage'],
    ['What services do you offer?', 'services'],
    ['What does term life cost?', 'quote'],
    ['What if I have insurance at work?', 'work'],
    ['How do annuities work?', 'annuity'],
    ['Where can I download the checklist?', 'review'],
    ['Protect my business', 'business'],
    ['My question is outside these topics', 'other'],
    ['<script>alert(1)</script>', 'other'],
  ]) assert.equal(guideTopic(question), topic, question)
})
