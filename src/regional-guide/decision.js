import Alpine from 'alpinejs';
import {decisionPanel} from '../opening-guide/decision-panel.js';
import '../opening-guide/decision-panel.css';
import template from './decision.html?raw';

Alpine.data('regionalDecisionPanel', () => decisionPanel('decision.name'));

class RegionalDecision extends HTMLElement {
  connectedCallback() {
    if (!this.firstElementChild) this.innerHTML = template;
  }
}

if (!customElements.get('regional-decision')) customElements.define('regional-decision', RegionalDecision);
