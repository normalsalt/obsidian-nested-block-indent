import { Plugin } from 'obsidian';
import { codeScroll } from './code-scroll';
import { nestedBlockIndent, scanField } from './live-preview';

export default class NestedBlockIndentPlugin extends Plugin {
	onload() {
		this.registerEditorExtension([scanField, nestedBlockIndent, codeScroll]);
	}
}
