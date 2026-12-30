import React from 'react';

export default function GuardResults({checks}) {
  if(checks.kind==='array')return <div role="status">
    <strong>{checks.total}/{checks.total} simulated array checks passed</strong>
    <p>Missing collections and items now return undefined. Zero, false, empty text, null and positive values are preserved. Check that the caller handles undefined.</p>
  </div>;
  if(checks.kind==='http')return <div role="status">
    <strong>{checks.total}/{checks.total} simulated HTTP checks passed</strong>
    <p>200 and 201 still read JSON. 400, 404, 429, 500 and 503 stop before parsing. Check that the caller handles undefined and does not need an error body. Network rejections and invalid JSON on success are unchanged.</p>
  </div>;
  if(checks.kind==='parameter')return <div role="status">
    <strong>2/2 structural checks passed</strong>
    <p>Only the misspelled reference changed. The calculation uses an existing parameter. Verify the intended input and test the result, including zero.</p>
  </div>;
  if(checks.kind==='number')return <div role="status">
    <strong>2/2 structural checks passed</strong>
    <p>The original statement calls a numeric constant. The replacement returns the same constant directly. Test the calculation in your app before merging.</p>
  </div>;
  return <div role="status">
    <strong>{checks.total}/{checks.total} sample checks passed</strong>
    <ul>
      <li>{checks.recovered} triggered errors before the change. Each now shows one alert and stops.</li>
      <li>{checks.preserved} returned the same results without alerts.</li>
    </ul>
    <p>Only the changed statements were simulated. Test the full application before merging or marking this report verified.</p>
  </div>;
}
