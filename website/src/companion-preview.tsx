import React from 'react';
import { createRoot } from 'react-dom/client';
import { CompanionApp } from '../../src/companion/CompanionApp';
import '../../src/companion/companion.css';
import './companion-preview.css';
import { useDemoWorkspace } from './demo-workspace';

function CompanionDemo() {
  const { agents, telemetry, stamp } = useDemoWorkspace();
  return <CompanionApp demoSnapshot={{
    hostName: 'Atlas', version: 'demo', agents, telemetry, macros: [], recentAudit: [],
    device: { id: 'demo-phone', name: 'Demo phone', deviceType: 'phone', role: 'read_only',
      createdAt: stamp, lastSeenAt: stamp, revoked: false },
  }}/>;
}

const params = new URLSearchParams(location.search);
document.body.classList.toggle('phone-embed', params.get('embed') === 'phone');
createRoot(document.getElementById('root')!).render(params.has('demo') ? <CompanionDemo/> : <CompanionApp preview/>);
