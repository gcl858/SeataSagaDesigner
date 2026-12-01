import { isAllowedDesignerUrl } from './hostBridge';
import { buildZipArchive, ZipEntryInput } from './zipBuilder';

export interface VsCodeExtensionOptions {
  designerUrl: string;
  defaultFormat?: 'yaml' | 'json';
  extensionVersion?: string;
  publisher?: string;
  syncDiagnostics?: boolean;
  autoScanSubMachines?: boolean;
  splitLayoutFile?: boolean;
}

export const EXTENSION_NAME = 'seata-saga-designer';
export const DEFAULT_EXTENSION_VERSION = '1.0.0';
export const DEFAULT_EXTENSION_PUBLISHER = 'seata-saga-tools';
export const VSCODE_ENGINE_VERSION = '^1.85.0';

// Embedded 128x128 RGBA PNG icon (Apache Seata Saga node-graph emblem)
const EXTENSION_ICON_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAAFd0lEQVR42u3d2U4UQRTGcZ7EFVBQwAsvTAQUFFd8G1/GVzExXLujuFz4IiZGx3QPPdNL7eupOl8l597k9w9pu6tqVlYir4vHP2cXj39I51Izz3XzfTCXn9nOt9mVp/Zz9Uk3Z8az+lg0X6Wz1swj+ayUsi68aKBFA3xX/Pl8Gcz60XzIoHcD/HT448kKD/y8+ElDGMMDnw5+9BCAXwb++tHp7NrD0xnwGeN3A3zG+EEiAH7Z+F4RAL8OfKcIgF8XvlUEwK8T3zgC4NeLf/2BJgDg140/n88zvNtnjC8NAPg88KURAJ8PvjQA4PPAnwQAfF74kwiAzw9fEwDwa8dXBAB8DviSAIDPBX/jcBIA8DnhLwIAPk/8RQTA54uvDAD49eNvHH4SBwB8HvjCAIDPB38SAPB54Q8CAD4//EUAwOeJ3wYAfL748wAqwvdd3PA39QHQx4+1OOBvHigD4Iu/jKBufEUA8fBvn70qAr8fQUr8O29+J8OXBBAWvwHXDVX8bsXEb8B1EwtfEEA4fBP48aR62IsXQFh4VQgh8EcB5MW3iYBmAHHx+xGEwu8FQAPfJIJciwJ+N6HwzwOgha+KoHmpQy+AtPjTCNzxJwGkeOBzDaB7q0crgPAPfHYB+OFvHnxcBkAJfxxB/7UunQDy4S8j8MNfBBDi//kxAjj59W8yuZbo32IzqQKwwW8DCPWSBwHkD8AW3yEA9Rs+BJAvABf8G/etAkiLL4ugxABi4PcjcMW3CED/EQd/AfL8BfDBNwzA7CseAkgfgC++QQDmn3FjBCDawZNr+X7SjRKAJ74mALvv+AhA/T0/fQB6fEUAbps5YuNTD0C3mYMaviQA9508sQNYIxyAyU6eNAGY4wsC8N/GFRO/26hZIn7ICELhjwIIt4cvJj61AFz28FHB7wUQfgNnLHxKAfhs4KSAfx5A3N27Pg98qkMbJeP3J+UDnzCA1Cd25uD+J3b+vn5ZPL7oa16oN3xm88E+ACrHtZoAYkZAZd9+TPyb9ywDoHRWrwugP5Se9kvAtwqA2kFNUQDN1HJiJwW+cQAUT+m6BQD8Pr5RAFSPaNsHAPwxvjYAyufz7QIAvghfGQD1yxnMAwC+DF8aQAk3c5gFAHwVvjCAUq5l0QcAfB3+JICS7uRRB5AG/8/JapDJhT8IoLQLmeQBxMUPhS6PIR3+IoASb+OSBVAy/jiC2PhtAKVexRYqAGr43aTA7wVQ3j18IQKgim8fgRv+1n4bQJmXMPoGYPPARzsAd3yrAKjdwOkTQK6n/fAB+OFv7b83C4Di9auuAZSCr4/AH98oAKp377oE4PKSh2YAYfC1AVC+eNk2ANc3fPQCCIevDID6rduyAEIPrQDC4ksDKOHKdX4BhMcXBlDKffu8AoiDPwmgtB9b4BFAPPxBACX+0gaHAGLiLwIo/WdWEIAbfhsAfmNHvZmjpABs8SUBAL/EAFzwt/cmAQC/xABc8UcBAF82teL3AgC+agMn1QB88c8DAL5u9y7FAELgKwMA/nCnbo3423vvxAEAX7xXvzZ8YQDAVx/YqAl/EgDw7U7slPS0L8IfBAB8Ose1UuEvAgA+T/w2AODzxZ8HAHy2+Dv6AIBfM/7OrjIA4NeOrwgA+BzwJQEAnwu+IADgc8IfBQB8bvhtAM0CPmP8cQDA54EvDAD4fPAnAQCfF/7O7ttlAMDnh+8RAPBrwB8EYB4B8KvENwsA+LXgOwQA/Jrwb90VBCCPAPgs8MUBAL82fGUAwwiAzw5/GQDwa8Q3CqBZwGeM7xIB8CvDt4kA+JXim0QA/MrxVREAnwm+KALgM8PvRwB8pvj9BfxCX/KkDgH4md/t54wB+Im/51NdwA+0dTvS+g/Ncp3V4EtDnwAAAABJRU5ErkJggg==';

export function normalizeDesignerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (isAllowedDesignerUrl(trimmed)) {
    return trimmed;
  }
  return 'http://localhost:3000';
}

export function isValidSemVer(version: string): boolean {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version.trim());
}

export function normalizeExtensionVersion(rawVersion?: string): string {
  const trimmed = (rawVersion ?? '').trim();
  return isValidSemVer(trimmed) ? trimmed : DEFAULT_EXTENSION_VERSION;
}

export function isValidPublisher(publisher: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(publisher.trim());
}

export function normalizePublisher(rawPublisher?: string): string {
  const trimmed = (rawPublisher ?? '').trim().toLowerCase();
  return isValidPublisher(trimmed) ? trimmed : DEFAULT_EXTENSION_PUBLISHER;
}

export function getVsixFileName(options: Pick<VsCodeExtensionOptions, 'extensionVersion'>): string {
  const version = normalizeExtensionVersion(options.extensionVersion);
  return `${EXTENSION_NAME}-${version}.vsix`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function buildExtensionIconPng(): Uint8Array {
  return decodeBase64ToUint8Array(EXTENSION_ICON_PNG_BASE64);
}

export function buildContentTypesXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/>
  <Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".md" ContentType="text/markdown"/>
  <Default Extension=".txt" ContentType="text/plain"/>
  <Default Extension=".png" ContentType="image/png"/>
  <Default Extension=".code-snippets" ContentType="application/json"/>
  <Default Extension=".vsixmanifest" ContentType="text/xml"/>
</Types>
`;
}

export function buildVsixManifestXml(options: VsCodeExtensionOptions): string {
  const version = normalizeExtensionVersion(options.extensionVersion);
  const publisher = normalizePublisher(options.publisher);
  const displayName = 'Apache Seata Saga State Machine Designer';
  const description =
    'Visual BPMN-style designer, YAML/JSON comment-preserving editor, bidirectional cursor sync, multi-level SubStateMachine drill-down, JSON Schema validation, and Saga compensation simulator for VS Code.';
  const tags = 'seata,saga,state-machine,distributed-transaction,yaml,json';
  const categories = 'Visualization,Programming Languages,Other';

  return `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${escapeXml(EXTENSION_NAME)}" Version="${escapeXml(version)}" Publisher="${escapeXml(publisher)}" />
    <DisplayName>${escapeXml(displayName)}</DisplayName>
    <Description xml:space="preserve">${escapeXml(description)}</Description>
    <Tags>${escapeXml(tags)}</Tags>
    <Categories>${escapeXml(categories)}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${escapeXml(VSCODE_ENGINE_VERSION)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui,workspace" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="" />
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/icon.png</Icon>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/icon.png" Addressable="true" />
  </Assets>
</PackageManifest>
`;
}

export function buildExtensionPackageJson(
  options: VsCodeExtensionOptions
): string {
  const designerUrl = normalizeDesignerUrl(options.designerUrl);
  const defaultFormat = options.defaultFormat ?? 'yaml';
  const version = normalizeExtensionVersion(options.extensionVersion);
  const publisher = normalizePublisher(options.publisher);
  const syncDiagnostics = options.syncDiagnostics ?? true;
  const autoScanSubMachines = options.autoScanSubMachines ?? true;
  const splitLayoutFile = options.splitLayoutFile ?? true;

  const manifest = {
    name: EXTENSION_NAME,
    displayName: 'Apache Seata Saga State Machine Designer',
    description:
      'Visual BPMN-style designer, YAML/JSON comment-preserving editor, bidirectional cursor sync, multi-level SubStateMachine drill-down, JSON Schema validation, and Saga compensation simulator for VS Code.',
    version,
    publisher,
    license: 'Apache-2.0',
    icon: 'icon.png',
    engines: {
      vscode: VSCODE_ENGINE_VERSION,
    },
    categories: ['Visualization', 'Programming Languages', 'Other'],
    keywords: [
      'seata',
      'saga',
      'state-machine',
      'distributed-transaction',
      'yaml',
      'json',
    ],
    extensionKind: ['ui', 'workspace'],
    main: './dist/extension.js',
    browser: './dist/extension.js',
    activationEvents: [
      'onCustomEditor:seataSaga.visualDesigner',
      'onCommand:seataSaga.openDesigner',
      'onCommand:seataSaga.openDesignerToSide',
      'onCommand:seataSaga.newStateMachine',
      'workspaceContains:**/*.saga.{json,yaml,yml}',
      'workspaceContains:**/*.statemachine.{json,yaml,yml}',
    ],
    contributes: {
      customEditors: [
        {
          viewType: 'seataSaga.visualDesigner',
          displayName: 'Seata Saga Visual Designer',
          selector: [
            { filenamePattern: '*.saga.json' },
            { filenamePattern: '*.saga.yaml' },
            { filenamePattern: '*.saga.yml' },
            { filenamePattern: '*.statemachine.json' },
            { filenamePattern: '*.statemachine.yaml' },
            { filenamePattern: '*.statemachine.yml' },
          ],
          priority: 'default',
        },
        {
          viewType: 'seataSaga.visualDesigner',
          displayName: 'Seata Saga Visual Designer',
          selector: [
            { filenamePattern: '*.json' },
            { filenamePattern: '*.yaml' },
            { filenamePattern: '*.yml' },
          ],
          priority: 'option',
        },
      ],
      commands: [
        {
          command: 'seataSaga.openDesigner',
          title: 'Seata Saga: Open Visual Designer',
          icon: '$(type-hierarchy-sub)',
        },
        {
          command: 'seataSaga.openDesignerToSide',
          title: 'Seata Saga: Open Visual Designer to the Side',
          icon: '$(split-horizontal)',
        },
        {
          command: 'seataSaga.newStateMachine',
          title: 'Seata Saga: New State Machine (JSON / YAML)',
          icon: '$(new-file)',
        },
      ],
      menus: {
        'editor/title': [
          {
            command: 'seataSaga.openDesignerToSide',
            when: 'resourceExtname == .json || resourceExtname == .yaml || resourceExtname == .yml',
            group: 'navigation',
          },
        ],
        'explorer/context': [
          {
            command: 'seataSaga.openDesigner',
            when: 'resourceExtname == .json || resourceExtname == .yaml || resourceExtname == .yml',
            group: 'navigation',
          },
          {
            command: 'seataSaga.openDesignerToSide',
            when: 'resourceExtname == .json || resourceExtname == .yaml || resourceExtname == .yml',
            group: 'navigation',
          },
        ],
      },
      jsonValidation: [
        {
          fileMatch: ['*.saga.json', '*.statemachine.json'],
          url: './schemas/seata-saga.schema.json',
        },
      ],
      snippets: [
        {
          language: 'yaml',
          path: './snippets/seata-saga.code-snippets',
        },
        {
          language: 'json',
          path: './snippets/seata-saga.code-snippets',
        },
      ],
      configuration: {
        title: 'Seata Saga Designer',
        properties: {
          'seataSaga.designerUrl': {
            type: 'string',
            default: designerUrl,
            description:
              'HTTPS or localhost URL hosting the Seata Saga Designer app (loaded with ?embed=vscode inside the Webview).',
          },
          'seataSaga.defaultFormat': {
            type: 'string',
            enum: ['yaml', 'json'],
            default: defaultFormat,
            description:
              'Default format used when creating new Seata Saga state machines or auto-scaffolding SubStateMachine files.',
          },
          'seataSaga.syncDiagnostics': {
            type: 'boolean',
            default: syncDiagnostics,
            description:
              'Publish Seata Saga structural validation errors and warnings directly to the VS Code Problems panel.',
          },
          'seataSaga.autoScanSubMachines': {
            type: 'boolean',
            default: autoScanSubMachines,
            description:
              'Automatically scan workspace *.json/*.yaml files using vscode.workspace.fs to resolve SubStateMachine drill-down references.',
          },
          'seataSaga.splitLayoutFile': {
            type: 'boolean',
            default: splitLayoutFile,
            description:
              'Keep Seata StateMachine files pure by storing canvas layout bounds and Catch anchors in a companion sibling *.layout.yaml / *.layout.json sidecar file.',
          },
        },
      },
    },
  };

  return JSON.stringify(manifest, null, 2) + '\n';
}

export function buildSeataSagaJsonSchema(): string {
  const schema = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'Apache Seata Saga State Machine',
    type: 'object',
    required: ['Name', 'StartState', 'States'],
    properties: {
      Name: { type: 'string', description: 'Unique name of the Seata Saga state machine.' },
      Comment: { type: 'string', description: 'Human-readable description of the workflow.' },
      StartState: { type: 'string', description: 'Key of the initial state in States.' },
      Version: { type: 'string', description: 'State machine version (e.g. 0.0.1).' },
      Type: { type: 'string', default: 'STATE_LANG' },
      Persist: { type: 'boolean', default: true },
      States: {
        type: 'object',
        minProperties: 1,
        additionalProperties: {
          type: 'object',
          required: ['Type'],
          properties: {
            Type: {
              type: 'string',
              enum: [
                'ServiceTask',
                'ScriptTask',
                'Choice',
                'SubStateMachine',
                'CompensationTrigger',
                'Succeed',
                'Fail',
              ],
            },
            Comment: { type: 'string' },
            ServiceName: { type: 'string' },
            ServiceMethod: { type: 'string' },
            ServiceType: { type: 'string', enum: ['SpringBean', 'SOFARPC', 'Dubbo', 'gRPC'] },
            CompensateState: { type: 'string' },
            IsForCompensation: { type: 'boolean' },
            IsAsync: { type: 'boolean' },
            IsRetryPersistModeUpdate: { type: 'boolean' },
            IsCompensatePersistModeUpdate: { type: 'boolean' },
            StateMachineName: { type: 'string' },
            ScriptType: { type: 'string', enum: ['groovy', 'javascript', 'spel'] },
            ScriptContent: { type: 'string' },
            Input: { type: 'array' },
            Output: { type: 'object' },
            Status: { type: 'object' },
            Retry: { type: 'array' },
            Catch: {
              type: 'array',
              items: {
                type: 'object',
                required: ['Exceptions', 'Next'],
                properties: {
                  Exceptions: { type: 'array', items: { type: 'string' } },
                  Next: { type: 'string' },
                },
              },
            },
            Choices: {
              type: 'array',
              items: {
                type: 'object',
                required: ['Expression', 'Next'],
                properties: {
                  Expression: { type: 'string' },
                  Next: { type: 'string' },
                },
              },
            },
            Default: { type: 'string' },
            Next: { type: 'string' },
            ErrorCode: { type: 'string' },
            Message: { type: 'string' },
          },
        },
      },
    },
  };
  return JSON.stringify(schema, null, 2) + '\n';
}

export function buildSeataSagaSnippets(): string {
  const snippets = {
    'Seata Saga ServiceTask (YAML)': {
      scope: 'yaml',
      prefix: 'seata-service-task',
      body: [
        '${1:TaskName}:',
        '  Type: ServiceTask',
        '  ServiceName: ${2:demoService}',
        '  ServiceMethod: ${3:execute}',
        '  ServiceType: ${4|SpringBean,Dubbo,SOFARPC,gRPC|}',
        '  CompensateState: ${5:CompensateTask}',
        '  Next: ${6:Succeed}',
      ],
      description: 'Insert an Apache Seata Saga ServiceTask state in YAML',
    },
    'Seata Saga Compensation ServiceTask (YAML)': {
      scope: 'yaml',
      prefix: 'seata-compensate-task',
      body: [
        '${1:CompensateTask}:',
        '  Type: ServiceTask',
        '  ServiceName: ${2:demoService}',
        '  ServiceMethod: ${3:compensate}',
        '  ServiceType: ${4|SpringBean,Dubbo,SOFARPC,gRPC|}',
        '  IsForCompensation: true',
      ],
      description: 'Insert an Apache Seata Saga compensation task in YAML',
    },
    'Seata Saga Choice State (YAML)': {
      scope: 'yaml',
      prefix: 'seata-choice',
      body: [
        '${1:ChoiceState}:',
        '  Type: Choice',
        '  Choices:',
        '    - Expression: "${2:[result] == true}"',
        '      Next: ${3:Succeed}',
        '  Default: ${4:Fail}',
      ],
      description: 'Insert an Apache Seata Saga Choice state in YAML',
    },
    'Seata Saga SubStateMachine (YAML)': {
      scope: 'yaml',
      prefix: 'seata-submachine',
      body: [
        '${1:SubWorkflow}:',
        '  Type: SubStateMachine',
        '  StateMachineName: ${2:subWorkflowSaga}',
        '  Next: ${3:Succeed}',
      ],
      description: 'Insert an Apache Seata Saga SubStateMachine reference in YAML',
    },
    'Seata Saga ServiceTask (JSON)': {
      scope: 'json',
      prefix: 'seata-service-task',
      body: [
        '"${1:TaskName}": {',
        '  "Type": "ServiceTask",',
        '  "ServiceName": "${2:demoService}",',
        '  "ServiceMethod": "${3:execute}",',
        '  "ServiceType": "${4|SpringBean,Dubbo,SOFARPC,gRPC|}",',
        '  "CompensateState": "${5:CompensateTask}",',
        '  "Next": "${6:Succeed}"',
        '}',
      ],
      description: 'Insert an Apache Seata Saga ServiceTask state in JSON',
    },
  };
  return JSON.stringify(snippets, null, 2) + '\n';
}

export function buildExtensionLicenseTxt(): string {
  return `Apache License
Version 2.0, January 2004
http://www.apache.org/licenses/

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
`;
}

/**
 * Generates the zero-dependency CommonJS bundle (`dist/extension.js`) packaged inside the `.vsix`.
 * Uses ONLY `vscode` APIs + Web Standard `TextEncoder`/`TextDecoder` so it runs reliably
 * across Windows, macOS, and Linux VS Code Desktop (and Remote/WSL/SSH) with zero native dependencies.
 */
export function buildWebExtensionBundleJs(
  options: VsCodeExtensionOptions
): string {
  const defaultDesignerUrl = normalizeDesignerUrl(options.designerUrl);
  const defaultFormat = options.defaultFormat ?? 'yaml';
  const defaultSplitLayout = options.splitLayoutFile ?? true;
  const defaultSyncDiagnostics = options.syncDiagnostics ?? true;
  const defaultAutoScan = options.autoScanSubMachines ?? true;

  return `// Apache Seata Saga State Machine Designer - VS Code Extension Bundle
// Packaged as a standard .vsix archive with zero external runtime dependencies.
'use strict';

const vscode = require('vscode');

const VIEW_TYPE = 'seataSaga.visualDesigner';
const DEFAULT_DESIGNER_URL = ${JSON.stringify(defaultDesignerUrl)};
const DEFAULT_FORMAT = ${JSON.stringify(defaultFormat)};
const DEFAULT_SPLIT_LAYOUT = ${JSON.stringify(defaultSplitLayout)};
const DEFAULT_SYNC_DIAGNOSTICS = ${JSON.stringify(defaultSyncDiagnostics)};
const DEFAULT_AUTO_SCAN = ${JSON.stringify(defaultAutoScan)};
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

/** @param {string} rawUrl */
function isAllowedDesignerUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** @param {string} text */
function normalizeLineEndings(text) {
  return String(text || '').replace(/\\r\\n/g, '\\n');
}

/** @param {string} filePath */
function detectFormatFromPath(filePath) {
  const lower = String(filePath || '').toLowerCase();
  return lower.endsWith('.yaml') || lower.endsWith('.yml') ? 'yaml' : 'json';
}

/** @param {string} filePath */
function isSagaFilePath(filePath) {
  return /\\.(saga|statemachine)\\.(json|ya?ml)$/i.test(String(filePath || ''));
}

/** @param {string} filePath */
function isLayoutSidecarPath(filePath) {
  return /\\.(layout|style)\\.(json|ya?ml)$/i.test(String(filePath || ''));
}

/** @param {string} filePath */
function getBaseFileName(filePath) {
  const parts = String(filePath || '').split(/[\\\\/]/);
  return parts[parts.length - 1] || 'statemachine.saga.yaml';
}

function getCurrentVsCodeTheme() {
  const kind = vscode.window.activeColorTheme.kind;
  return kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast
    ? 'dark'
    : 'light';
}

function getCurrentLocale() {
  const lang = String(vscode.env.language || '').toLowerCase();
  return lang.startsWith('zh') ? 'zh-TW' : 'en';
}

function getConfiguredDesignerUrl() {
  const config = vscode.workspace.getConfiguration('seataSaga');
  const configured = String(config.get('designerUrl') || DEFAULT_DESIGNER_URL).trim().replace(/\\/+$/, '');
  return isAllowedDesignerUrl(configured) ? configured : DEFAULT_DESIGNER_URL;
}

/**
 * Extract top-level Seata State Machine Name from JSON or YAML without heavy dependencies.
 * @param {string} content
 * @param {'json' | 'yaml'} format
 */
function extractStateMachineName(content, format) {
  if (format === 'json') {
    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed.Name === 'string' && parsed.States && typeof parsed.States === 'object') {
        return parsed.Name.trim();
      }
    } catch {
      return null;
    }
    return null;
  }
  const hasStates = /^States\\s*:/m.test(content);
  if (!hasStates) return null;
  const nameMatch = content.match(/^Name\\s*:\\s*['"]?([^'"\\r\\n#]+?)['"]?\\s*(?:#.*)?$/m);
  return nameMatch ? nameMatch[1].trim() : null;
}

/**
 * Derive sibling sidecar layout URI for a Seata state machine document URI.
 * e.g. order.saga.yaml -> order.saga.layout.yaml
 * @param {vscode.Uri} docUri
 * @param {'json' | 'yaml'} [forcedFormat]
 */
function deriveLayoutSiblingUri(docUri, forcedFormat) {
  const format = forcedFormat || detectFormatFromPath(docUri.path);
  const ext = format === 'yaml' ? 'yaml' : 'json';
  const basePath = String(docUri.path || '')
    .replace(/\\.(layout|style)\\.(json|ya?ml)$/i, '')
    .replace(/\\.(json|ya?ml)$/i, '');
  return docUri.with({ path: \`\${basePath}.layout.\${ext}\` });
}

/**
 * Candidate sidecar URIs for matching a document's sibling layout file.
 * @param {vscode.Uri} docUri
 */
function getSiblingLayoutCandidates(docUri) {
  const primaryFmt = detectFormatFromPath(docUri.path);
  const altFmt = primaryFmt === 'yaml' ? 'json' : 'yaml';
  const candidates = [
    deriveLayoutSiblingUri(docUri, primaryFmt),
    deriveLayoutSiblingUri(docUri, altFmt),
  ];
  const strippedSaga = docUri.with({
    path: docUri.path.replace(/\\.(saga|statemachine)(?=\\.(json|ya?ml)$)/i, ''),
  });
  if (strippedSaga.path !== docUri.path) {
    candidates.push(deriveLayoutSiblingUri(strippedSaga, primaryFmt));
    candidates.push(deriveLayoutSiblingUri(strippedSaga, altFmt));
  }
  return candidates;
}

/**
 * Try reading sibling layout sidecar file (supports .saga.layout.yaml, .layout.yaml, .layout.json).
 * @param {vscode.Uri} docUri
 */
async function readSiblingLayoutSidecar(docUri) {
  const candidates = getSiblingLayoutCandidates(docUri);
  for (const candidate of candidates) {
    try {
      const rawBytes = await vscode.workspace.fs.readFile(candidate);
      return {
        uri: candidate,
        fileName: getBaseFileName(candidate.path),
        format: detectFormatFromPath(candidate.path),
        content: decoder.decode(rawBytes),
      };
    } catch {
      // Candidate does not exist; try next
    }
  }
  return null;
}

/**
 * Scan workspace using vscode.workspace.findFiles + vscode.workspace.fs
 * to automatically discover sibling SubStateMachine definitions and their layout sidecars.
 * @param {string} excludeUriString
 */
async function scanWorkspaceSubMachines(excludeUriString) {
  const config = vscode.workspace.getConfiguration('seataSaga');
  if (!config.get('autoScanSubMachines', DEFAULT_AUTO_SCAN)) {
    return [];
  }

  const subMachines = [];
  try {
    const uris = await vscode.workspace.findFiles(
      '**/*.{json,yaml,yml}',
      '**/{node_modules,.git,dist,build,.next}/**',
      80
    );

    for (const uri of uris) {
      if (uri.toString() === excludeUriString) continue;
      if (isLayoutSidecarPath(uri.path)) continue;
      try {
        const stat = await vscode.workspace.fs.stat(uri);
        if (stat.size > 512 * 1024) continue;
        const rawBytes = await vscode.workspace.fs.readFile(uri);
        const content = decoder.decode(rawBytes);
        const format = detectFormatFromPath(uri.path);
        const name = extractStateMachineName(content, format);
        if (name) {
          const siblingLayout = await readSiblingLayoutSidecar(uri);
          subMachines.push({
            name,
            format,
            content,
            uri: uri.toString(),
            ...(siblingLayout
              ? {
                  layoutContent: siblingLayout.content,
                  layoutFormat: siblingLayout.format,
                  layoutUri: siblingLayout.uri.toString(),
                }
              : {}),
          });
        }
      } catch {
        // Ignore unreadable workspace files
      }
    }
  } catch {
    // Workspace may be empty in single-file mode
  }
  return subMachines;
}

/**
 * Build CSP-hardened Webview HTML that embeds the configured Seata Saga Designer
 * and relays messages strictly for the verified designer origin.
 * @param {string} designerUrl
 * @param {'light' | 'dark'} theme
 * @param {'zh-TW' | 'en'} locale
 */
function buildWebviewHtml(designerUrl, theme, locale) {
  const origin = new URL(designerUrl).origin;
  const iframeSrc = \`\${designerUrl}/?embed=vscode&theme=\${encodeURIComponent(theme)}&locale=\${encodeURIComponent(locale)}\`;
  const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);

  return \`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src \${origin}; style-src 'unsafe-inline'; script-src 'nonce-\${nonce}';" />
  <title>Seata Saga Designer</title>
  <style>
    html, body, iframe {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      border: 0;
      overflow: hidden;
      background: transparent;
    }
  </style>
</head>
<body>
  <iframe
    id="seata-designer-frame"
    src="\${iframeSrc}"
    allow="clipboard-write"
    sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-popups"
  ></iframe>
  <script nonce="\${nonce}">
    (function () {
      const vscode = acquireVsCodeApi();
      const frame = document.getElementById('seata-designer-frame');
      const expectedOrigin = \${JSON.stringify(origin)};
      const pendingHostMessages = [];
      let designerReady = false;

      window.addEventListener('message', (event) => {
        if (event.source === frame.contentWindow) {
          if (event.origin !== expectedOrigin) return;
          const data = event.data;
          if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;
          if (data.type === 'designer:ready') {
            designerReady = true;
            while (pendingHostMessages.length > 0) {
              frame.contentWindow.postMessage(pendingHostMessages.shift(), expectedOrigin);
            }
          }
          vscode.postMessage(data);
          return;
        }

        const data = event.data;
        if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;
        if (!designerReady || !frame.contentWindow) {
          pendingHostMessages.push(data);
          return;
        }
        frame.contentWindow.postMessage(data, expectedOrigin);
      });
    })();
  </script>
</body>
</html>\`;
}

/**
 * Reveal and briefly flash the selected node/edge lines in any visible VS Code TextEditor
 * showing the same document (supports side-by-side Split Editor workflow!).
 */
const flashDecoration = vscode.window.createTextEditorDecorationType({
  isWholeLine: true,
  backgroundColor: 'rgba(37, 99, 235, 0.22)',
  borderWidth: '0 0 0 3px',
  borderStyle: 'solid',
  borderColor: 'rgba(37, 99, 235, 0.95)',
});

/**
 * @param {vscode.TextDocument} document
 * @param {number} startLine 1-indexed
 * @param {number} endLine 1-indexed
 */
function revealAndFlashLinesInTextEditor(document, startLine, endLine) {
  const editor = vscode.window.visibleTextEditors.find(
    (ed) => ed.document.uri.toString() === document.uri.toString()
  );
  if (!editor) return;

  const maxLine = Math.max(0, document.lineCount - 1);
  const s = Math.max(0, Math.min(maxLine, (startLine || 1) - 1));
  const e = Math.max(s, Math.min(maxLine, (endLine || startLine || 1) - 1));
  const range = new vscode.Range(s, 0, e, document.lineAt(e).text.length);

  editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  editor.setDecorations(flashDecoration, [range]);
  setTimeout(() => {
    editor.setDecorations(flashDecoration, []);
  }, 1150);
}

/**
 * Attach bidirectional sync between a VS Code TextDocument and a Webview.
 * Works identically for CustomTextEditorProvider and Open-to-Side WebviewPanel.
 * @param {vscode.TextDocument} document
 * @param {vscode.Webview} webview
 * @param {vscode.DiagnosticCollection} diagnosticCollection
 */
function bindDocumentToWebview(document, webview, diagnosticCollection) {
  const disposables = [];
  const subMachineUriMap = new Map();
  let lastAppliedFromWebview = null;
  let lastWrittenLayoutContent = null;
  let lastCursorKey = '';

  const siblingLayoutUriSet = new Set(
    getSiblingLayoutCandidates(document.uri).map((u) => u.toString())
  );

  const sendFullDocument = async () => {
    const splitLayoutFile = vscode.workspace
      .getConfiguration('seataSaga')
      .get('splitLayoutFile', DEFAULT_SPLIT_LAYOUT);
    const [subMachines, siblingLayout] = await Promise.all([
      scanWorkspaceSubMachines(document.uri.toString()),
      readSiblingLayoutSidecar(document.uri),
    ]);
    subMachineUriMap.clear();
    for (const sm of subMachines) {
      subMachineUriMap.set(sm.name, vscode.Uri.parse(sm.uri));
    }

    webview.postMessage({
      type: 'host:loadDocument',
      uri: document.uri.toString(),
      fileName: getBaseFileName(document.uri.path),
      format: detectFormatFromPath(document.uri.path),
      content: document.getText(),
      ...(siblingLayout
        ? {
            layoutContent: siblingLayout.content,
            layoutFormat: siblingLayout.format,
            layoutFileName: siblingLayout.fileName,
          }
        : {}),
      splitLayoutFile,
      theme: getCurrentVsCodeTheme(),
      locale: getCurrentLocale(),
      subMachines,
    });
  };

  disposables.push(
    webview.onDidReceiveMessage(async (msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'designer:ready') {
        await sendFullDocument();
        return;
      }

      if (msg.type === 'designer:updateDocument' && typeof msg.content === 'string') {
        if (normalizeLineEndings(document.getText()) !== normalizeLineEndings(msg.content)) {
          lastAppliedFromWebview = normalizeLineEndings(msg.content);
          const edit = new vscode.WorkspaceEdit();
          const fullRange = new vscode.Range(
            document.positionAt(0),
            document.positionAt(document.getText().length)
          );
          edit.replace(document.uri, fullRange, msg.content);
          await vscode.workspace.applyEdit(edit);
        }
        if (typeof msg.layoutContent === 'string' && msg.layoutContent.trim()) {
          const layoutFmt = msg.layoutFormat === 'json' ? 'json' : detectFormatFromPath(document.uri.path);
          const layoutUri = deriveLayoutSiblingUri(document.uri, layoutFmt);
          try {
            lastWrittenLayoutContent = normalizeLineEndings(msg.layoutContent);
            await vscode.workspace.fs.writeFile(layoutUri, encoder.encode(msg.layoutContent));
          } catch {
            // Untracked/untitled documents may not have a writable filesystem directory yet
          }
        }
        return;
      }

      if (msg.type === 'designer:updateSubMachine' && typeof msg.machineName === 'string' && typeof msg.content === 'string') {
        const existingUri = subMachineUriMap.get(msg.machineName);
        let targetUri = existingUri;
        if (targetUri) {
          await vscode.workspace.fs.writeFile(targetUri, encoder.encode(msg.content));
        } else if (msg.created) {
          const parentPath = document.uri.path;
          const dirPath = parentPath.slice(0, Math.max(0, parentPath.lastIndexOf('/')));
          const ext = msg.format === 'yaml' ? 'saga.yaml' : 'saga.json';
          const safeName = msg.machineName.replace(/[^a-zA-Z0-9_.-]/g, '_');
          targetUri = document.uri.with({ path: \`\${dirPath}/\${safeName}.\${ext}\` });
          await vscode.workspace.fs.writeFile(targetUri, encoder.encode(msg.content));
          subMachineUriMap.set(msg.machineName, targetUri);
        }
        if (targetUri && typeof msg.layoutContent === 'string' && msg.layoutContent.trim()) {
          const layoutFmt = msg.layoutFormat === 'json' ? 'json' : (msg.format === 'yaml' ? 'yaml' : 'json');
          const subLayoutUri = deriveLayoutSiblingUri(targetUri, layoutFmt);
          await vscode.workspace.fs.writeFile(subLayoutUri, encoder.encode(msg.layoutContent));
        }
        return;
      }

      if (msg.type === 'designer:diagnostics' && Array.isArray(msg.diagnostics)) {
        const syncEnabled = vscode.workspace
          .getConfiguration('seataSaga')
          .get('syncDiagnostics', DEFAULT_SYNC_DIAGNOSTICS);
        if (!syncEnabled) {
          diagnosticCollection.delete(document.uri);
          return;
        }
        const maxLine = Math.max(0, document.lineCount - 1);
        const mapped = msg.diagnostics.map((item) => {
          const s = Math.max(0, Math.min(maxLine, (Number(item.startLine) || 1) - 1));
          const e = Math.max(s, Math.min(maxLine, (Number(item.endLine) || s + 1) - 1));
          const range = new vscode.Range(s, 0, e, document.lineAt(e).text.length);
          const severity =
            item.severity === 'error'
              ? vscode.DiagnosticSeverity.Error
              : vscode.DiagnosticSeverity.Warning;
          const diag = new vscode.Diagnostic(range, String(item.message || ''), severity);
          diag.source = 'Seata Saga';
          diag.code = String(item.code || 'SAGA');
          return diag;
        });
        diagnosticCollection.set(document.uri, mapped);
        return;
      }

      if (msg.type === 'designer:revealSource') {
        revealAndFlashLinesInTextEditor(document, Number(msg.startLine), Number(msg.endLine));
        return;
      }

      if (msg.type === 'designer:exportSplitFiles' && Array.isArray(msg.files) && msg.files.length > 0) {
        const parentPath = document.uri.path;
        const dirPath = parentPath.slice(0, Math.max(0, parentPath.lastIndexOf('/')));
        const first = msg.files[0];
        const defaultUri = document.uri.with({ path: \`\${dirPath}/\${String(first.fileName || 'statemachine.yaml')}\` });
        const target = await vscode.window.showSaveDialog({ defaultUri });
        if (target) {
          const targetDir = target.path.slice(0, Math.max(0, target.path.lastIndexOf('/')));
          await vscode.workspace.fs.writeFile(target, encoder.encode(String(first.content || '')));
          const savedNames = [getBaseFileName(target.path)];
          for (let i = 1; i < msg.files.length; i += 1) {
            const extra = msg.files[i];
            const extraUri = target.with({ path: \`\${targetDir}/\${String(extra.fileName || \`file_\${i}\`)}\` });
            await vscode.workspace.fs.writeFile(extraUri, encoder.encode(String(extra.content || '')));
            savedNames.push(getBaseFileName(extraUri.path));
          }
          vscode.window.showInformationMessage(\`Seata Saga: Exported \${savedNames.join(' + ')}\`);
        }
        return;
      }

      if (msg.type === 'designer:exportFile' && typeof msg.content === 'string') {
        const defaultName = String(msg.fileName || 'statemachine.saga.yaml');
        const parentPath = document.uri.path;
        const dirPath = parentPath.slice(0, Math.max(0, parentPath.lastIndexOf('/')));
        const defaultUri = document.uri.with({ path: \`\${dirPath}/\${defaultName}\` });
        const target = await vscode.window.showSaveDialog({ defaultUri });
        if (target) {
          await vscode.workspace.fs.writeFile(target, encoder.encode(msg.content));
          vscode.window.showInformationMessage(\`Seata Saga: Exported \${getBaseFileName(target.path)}\`);
        }
        return;
      }

      if (msg.type === 'designer:notify' && typeof msg.message === 'string') {
        if (msg.level === 'error') vscode.window.showErrorMessage(msg.message);
        else if (msg.level === 'warning') vscode.window.showWarningMessage(msg.message);
        else vscode.window.showInformationMessage(msg.message);
      }
    })
  );

  // Main document edits -> push to Webview (with echo-loop guard)
  disposables.push(
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.toString() !== document.uri.toString()) return;
      if (event.contentChanges.length === 0) return;
      const currentText = normalizeLineEndings(document.getText());
      if (currentText === lastAppliedFromWebview) {
        lastAppliedFromWebview = null;
        return;
      }
      sendFullDocument();
    })
  );

  // Bidirectional Cursor -> Canvas Sync (supports both .saga.* logic file and .layout.* sidecar)
  if (typeof vscode.window.onDidChangeTextEditorSelection === 'function') {
    disposables.push(
      vscode.window.onDidChangeTextEditorSelection((event) => {
        const activeUri = event.textEditor.document.uri.toString();
        let fileKind = null;
        if (activeUri === document.uri.toString()) {
          fileKind = 'logic';
        } else if (siblingLayoutUriSet.has(activeUri)) {
          fileKind = 'layout';
        }
        if (!fileKind) return;
        const line = (event.selections[0]?.active.line ?? 0) + 1;
        const key = \`\${fileKind}:\${line}\`;
        if (key === lastCursorKey) return;
        lastCursorKey = key;
        webview.postMessage({
          type: 'host:cursorChanged',
          line,
          fileKind,
        });
      })
    );
  }

  // Watch external changes to sibling *.layout.* sidecar files (e.g. git checkout or manual edit)
  if (typeof vscode.workspace.createFileSystemWatcher === 'function') {
    const layoutWatcher = vscode.workspace.createFileSystemWatcher('**/*.layout.{yaml,yml,json}');
    const handleExternalLayoutChange = async (changedUri) => {
      if (!siblingLayoutUriSet.has(changedUri.toString())) return;
      try {
        const rawBytes = await vscode.workspace.fs.readFile(changedUri);
        const text = normalizeLineEndings(decoder.decode(rawBytes));
        if (text === lastWrittenLayoutContent) {
          lastWrittenLayoutContent = null;
          return;
        }
      } catch {
        // Sidecar deleted or unreadable; reload document cleanly
      }
      sendFullDocument();
    };
    layoutWatcher.onDidChange(handleExternalLayoutChange);
    layoutWatcher.onDidCreate(handleExternalLayoutChange);
    layoutWatcher.onDidDelete(handleExternalLayoutChange);
    disposables.push(layoutWatcher);
  }

  disposables.push(
    vscode.window.onDidChangeActiveColorTheme(() => {
      webview.postMessage({
        type: 'host:themeChanged',
        theme: getCurrentVsCodeTheme(),
      });
    })
  );

  return {
    dispose: () => {
      diagnosticCollection.delete(document.uri);
      for (const d of disposables) d.dispose();
    },
  };
}

class SeataSagaCustomEditorProvider {
  /** @param {vscode.DiagnosticCollection} diagnosticCollection */
  constructor(diagnosticCollection) {
    this.diagnosticCollection = diagnosticCollection;
  }

  /**
   * @param {vscode.TextDocument} document
   * @param {vscode.WebviewPanel} webviewPanel
   */
  async resolveCustomTextEditor(document, webviewPanel) {
    webviewPanel.webview.options = { enableScripts: true };
    webviewPanel.webview.html = buildWebviewHtml(
      getConfiguredDesignerUrl(),
      getCurrentVsCodeTheme(),
      getCurrentLocale()
    );
    const binding = bindDocumentToWebview(
      document,
      webviewPanel.webview,
      this.diagnosticCollection
    );
    webviewPanel.onDidDispose(() => binding.dispose());
  }
}

class SeataSagaCodeLensProvider {
  /** @param {vscode.TextDocument} document */
  provideCodeLenses(document) {
    if (!isSagaFilePath(document.uri.path)) return [];
    const topRange = new vscode.Range(0, 0, 0, 0);
    return [
      new vscode.CodeLens(topRange, {
        title: '$(type-hierarchy-sub) Open Seata Saga Visual Designer',
        command: 'seataSaga.openDesigner',
        arguments: [document.uri],
      }),
      new vscode.CodeLens(topRange, {
        title: '$(split-horizontal) Open to Side',
        command: 'seataSaga.openDesignerToSide',
        arguments: [document.uri],
      }),
    ];
  }
}

/** @param {vscode.ExtensionContext} context */
function activate(context) {
  const diagnosticCollection = vscode.languages.createDiagnosticCollection('seata-saga');
  context.subscriptions.push(diagnosticCollection);

  const provider = new SeataSagaCustomEditorProvider(diagnosticCollection);
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    })
  );

  if (typeof vscode.languages.registerCodeLensProvider === 'function') {
    context.subscriptions.push(
      vscode.languages.registerCodeLensProvider(
        [
          { pattern: '**/*.saga.{json,yaml,yml}' },
          { pattern: '**/*.statemachine.{json,yaml,yml}' },
        ],
        new SeataSagaCodeLensProvider()
      )
    );
  }

  if (typeof vscode.window.createStatusBarItem === 'function') {
    const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBar.command = 'seataSaga.openDesignerToSide';
    statusBar.text = '$(type-hierarchy-sub) Seata Saga';
    statusBar.tooltip = 'Open Seata Saga Visual Designer to the Side';
    const updateStatusBar = (editor) => {
      if (editor && isSagaFilePath(editor.document.uri.path)) {
        statusBar.show();
      } else {
        statusBar.hide();
      }
    };
    updateStatusBar(vscode.window.activeTextEditor);
    context.subscriptions.push(statusBar);
    if (typeof vscode.window.onDidChangeActiveTextEditor === 'function') {
      context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(updateStatusBar));
    }
  }

  const openPanelForUri = async (uri, viewColumn) => {
    const targetUri = uri || vscode.window.activeTextEditor?.document.uri;
    if (!targetUri) {
      vscode.window.showWarningMessage('Open a Seata Saga JSON or YAML file first.');
      return;
    }
    const doc = await vscode.workspace.openTextDocument(targetUri);
    const panel = vscode.window.createWebviewPanel(
      VIEW_TYPE,
      \`Saga: \${getBaseFileName(doc.uri.path)}\`,
      viewColumn,
      { enableScripts: true, retainContextWhenHidden: true }
    );
    panel.webview.html = buildWebviewHtml(
      getConfiguredDesignerUrl(),
      getCurrentVsCodeTheme(),
      getCurrentLocale()
    );
    const binding = bindDocumentToWebview(doc, panel.webview, diagnosticCollection);
    panel.onDidDispose(() => binding.dispose());
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('seataSaga.openDesigner', (uri) =>
      openPanelForUri(uri, vscode.ViewColumn.Active)
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('seataSaga.openDesignerToSide', (uri) =>
      openPanelForUri(uri, vscode.ViewColumn.Beside)
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('seataSaga.newStateMachine', async () => {
      const config = vscode.workspace.getConfiguration('seataSaga');
      const defaultFmt = config.get('defaultFormat', DEFAULT_FORMAT);
      const picked = await vscode.window.showQuickPick(
        [
          { label: 'YAML (.saga.yaml)', format: 'yaml' },
          { label: 'JSON (.saga.json)', format: 'json' },
        ],
        {
          placeHolder: \`Select Seata Saga format (default: \${defaultFmt.toUpperCase()})\`,
        }
      );
      if (!picked) return;
      const format = picked.format;
      const starter =
        format === 'yaml'
          ? \`# Apache Seata Saga State Machine\\nName: customSagaWorkflow\\nComment: Created from VS Code Seata Saga Designer\\nStartState: FirstServiceTask\\nVersion: 0.0.1\\nType: STATE_LANG\\nPersist: true\\nStates:\\n  FirstServiceTask:\\n    Type: ServiceTask\\n    ServiceName: demoService\\n    ServiceMethod: execute\\n    ServiceType: SpringBean\\n    Next: Succeed\\n  Succeed:\\n    Type: Succeed\\n\`
          : JSON.stringify(
              {
                Name: 'customSagaWorkflow',
                Comment: 'Created from VS Code Seata Saga Designer',
                StartState: 'FirstServiceTask',
                Version: '0.0.1',
                Type: 'STATE_LANG',
                Persist: true,
                States: {
                  FirstServiceTask: {
                    Type: 'ServiceTask',
                    ServiceName: 'demoService',
                    ServiceMethod: 'execute',
                    ServiceType: 'SpringBean',
                    Next: 'Succeed',
                  },
                  Succeed: { Type: 'Succeed' },
                },
              },
              null,
              2
            );

      const doc = await vscode.workspace.openTextDocument({
        language: format,
        content: starter,
      });
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
      await openPanelForUri(doc.uri, vscode.ViewColumn.Beside);
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
`;
}

export function buildExtensionReadmeMd(options: VsCodeExtensionOptions): string {
  const designerUrl = normalizeDesignerUrl(options.designerUrl);
  const version = normalizeExtensionVersion(options.extensionVersion);

  return `# Apache Seata Saga State Machine Designer (v${version})

Visual BPMN-style state machine designer, comment-preserving YAML/JSON editor, bidirectional cursor sync, multi-level \`SubStateMachine\` drill-down, JSON Schema validation, and Saga compensation simulator for VS Code.

## Key Features

- **Custom Editor & Split Side-by-Side Sync**: Automatically opens \`*.saga.yaml\` / \`*.saga.json\` / \`*.statemachine.*\` visually, with one-click side-by-side editing, canvas-to-code line flashing, and code-cursor-to-canvas focusing.
- **Split Layout Sidecar (\`*.layout.yaml\` / \`*.layout.json\`)**: Keeps production Seata Saga files clean while persisting canvas coordinates and Catch anchors in a companion sibling layout file with live external change watching.
- **Cross-File SubStateMachine Drill-Down**: Automatically indexes workspace state machines so double-clicking a \`SubStateMachine\` node drills in or scaffolds a sibling file.
- **Problems Panel, CodeLens, JSON Schema & Snippets**: Real-time structural diagnostics, top-of-file CodeLens actions, status bar shortcut, JSON Schema autocomplete, and YAML/JSON snippets.

## Settings (\`settings.json\`)

\`\`\`json
{
  "seataSaga.designerUrl": "${designerUrl}",
  "seataSaga.defaultFormat": "${options.defaultFormat ?? 'yaml'}",
  "seataSaga.syncDiagnostics": ${options.syncDiagnostics ?? true},
  "seataSaga.autoScanSubMachines": ${options.autoScanSubMachines ?? true},
  "seataSaga.splitLayoutFile": ${options.splitLayoutFile ?? true}
}
\`\`\`
`;
}

export function buildVsCodeExtensionVsixEntries(
  options: VsCodeExtensionOptions
): ZipEntryInput[] {
  return [
    {
      path: '[Content_Types].xml',
      content: buildContentTypesXml(),
    },
    {
      path: 'extension.vsixmanifest',
      content: buildVsixManifestXml(options),
    },
    {
      path: 'extension/package.json',
      content: buildExtensionPackageJson(options),
    },
    {
      path: 'extension/dist/extension.js',
      content: buildWebExtensionBundleJs(options),
    },
    {
      path: 'extension/schemas/seata-saga.schema.json',
      content: buildSeataSagaJsonSchema(),
    },
    {
      path: 'extension/snippets/seata-saga.code-snippets',
      content: buildSeataSagaSnippets(),
    },
    {
      path: 'extension/icon.png',
      content: buildExtensionIconPng(),
    },
    {
      path: 'extension/LICENSE.txt',
      content: buildExtensionLicenseTxt(),
    },
    {
      path: 'extension/README.md',
      content: buildExtensionReadmeMd(options),
    },
  ];
}

export function buildVsCodeExtensionVsix(
  options: VsCodeExtensionOptions
): Uint8Array {
  return buildZipArchive(buildVsCodeExtensionVsixEntries(options));
}
