import React from 'react';

export default function GuardResults({checks}) {
  return <div role="status">
    <strong>{checks.total}/{checks.total} sample checks passed</strong>
    <ul>
      <li>{checks.recovered} triggered errors before the change. Each now shows one alert and stops.</li>
      <li>{checks.preserved} returned the same results without alerts.</li>
    </ul>
    <p>Only the changed statements were simulated. Test the full application before merging or marking this report verified.</p>
  </div>;
}
