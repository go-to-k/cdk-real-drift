import type {
  CollectionTag,
  ParseOptions,
  ScalarTag,
  SchemaOptions,
  Tags,
  YAMLMap,
  YAMLSeq,
} from 'yaml';
import { parse as yamlParse } from 'yaml';

export type TemplateFormat = 'json' | 'yaml';

const FN_TAGS = [
  'GetAtt',
  'Sub',
  'Join',
  'Select',
  'Split',
  'If',
  'Equals',
  'And',
  'Or',
  'Not',
  'FindInMap',
  'Base64',
  'Cidr',
  'GetAZs',
  'ImportValue',
  'Length',
  'ToJsonString',
  'ForEach',
] as const;

function nodeJs(node: unknown): unknown {
  if (node === null || node === undefined) return null;
  if (typeof node === 'object' && 'toJSON' in (node as object))
    return (node as { toJSON(): unknown }).toJSON();
  return node;
}

function buildCustomTags(): Array<ScalarTag | CollectionTag> {
  const tags: Array<ScalarTag | CollectionTag> = [];
  tags.push({
    tag: '!Ref',
    resolve: (v: string) => ({ Ref: v }),
    identify: () => false,
  } as ScalarTag);
  tags.push({
    tag: '!Condition',
    resolve: (v: string) => ({ Condition: v }),
    identify: () => false,
  } as ScalarTag);
  tags.push({
    tag: '!Transform',
    collection: 'map',
    resolve: (n: YAMLMap) => ({ 'Fn::Transform': nodeJs(n) }),
    identify: () => false,
  } as CollectionTag);
  tags.push({
    tag: '!GetAtt',
    resolve(value: string): unknown {
      const dot = value.indexOf('.');
      // A throwing tag resolve aborts the whole parse; a 1-element GetAtt resolves to UNRESOLVED
      // instead.
      if (dot < 0) return { 'Fn::GetAtt': [value] };
      return { 'Fn::GetAtt': [value.slice(0, dot), value.slice(dot + 1)] };
    },
    identify: () => false,
  } as ScalarTag);
  tags.push({
    tag: '!GetAtt',
    collection: 'seq',
    resolve: (n: YAMLSeq) => ({ 'Fn::GetAtt': nodeJs(n) }),
    identify: () => false,
  } as CollectionTag);
  for (const name of FN_TAGS) {
    if (name === 'GetAtt') continue;
    const longKey = `Fn::${name}`;
    tags.push({
      tag: `!${name}`,
      resolve: (v: string | number | null) => ({ [longKey]: v }),
      identify: () => false,
    } as ScalarTag);
    tags.push({
      tag: `!${name}`,
      collection: 'seq',
      resolve: (n: YAMLSeq) => ({ [longKey]: nodeJs(n) }),
      identify: () => false,
    } as CollectionTag);
    tags.push({
      tag: `!${name}`,
      collection: 'map',
      resolve: (n: YAMLMap) => ({ [longKey]: nodeJs(n) }),
      identify: () => false,
    } as CollectionTag);
  }
  return tags;
}

const CUSTOM_TAGS = buildCustomTags();

const TRUE_BOOL_TEST = /^(?:[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/;
const FALSE_BOOL_TEST = /^(?:[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/;
const BOOL_TAG = 'tag:yaml.org,2002:bool';
const TIMESTAMP_TAG = 'tag:yaml.org,2002:timestamp';
const INT_TAG = 'tag:yaml.org,2002:int';
const FLOAT_TAG = 'tag:yaml.org,2002:float';

const EXOTIC_NUMBER_FORMATS = new Set(['OCT', 'HEX', 'BIN', 'TIME']);
const CFN_INT_TEST = /^[-+]?(?:0|[1-9][0-9]*)$/;
const CFN_FLOAT_TEST = /^[-+]?(?:(?:0|[1-9][0-9]*)(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?$/;

function restrictYaml11Tags(baseTags: Tags): Tags {
  const restricted: Tags = [];
  for (const tag of baseTags) {
    if (typeof tag === 'string') {
      restricted.push(tag);
      continue;
    }
    if (tag.tag === TIMESTAMP_TAG) {
      // Override resolve, don't drop the tag: a dropped one still resolves explicit `!!timestamp`
      // to a Date via knownTags.
      const scalar = tag as ScalarTag;
      restricted.push({
        ...scalar,
        resolve: (value: string) => value,
      } as ScalarTag);
      continue;
    }
    if (tag.tag === INT_TAG) {
      const scalar = tag as ScalarTag;
      if (scalar.format && EXOTIC_NUMBER_FORMATS.has(scalar.format)) continue;
      restricted.push({ ...scalar, test: CFN_INT_TEST } as ScalarTag);
      continue;
    }
    if (tag.tag === FLOAT_TAG) {
      const scalar = tag as ScalarTag;
      const isNaNTag = scalar.test instanceof RegExp && scalar.test.test('.inf');
      if ((scalar.format && EXOTIC_NUMBER_FORMATS.has(scalar.format)) || isNaNTag) continue;
      restricted.push({ ...scalar, test: CFN_FLOAT_TEST } as ScalarTag);
      continue;
    }
    if (tag.tag === BOOL_TAG) {
      const scalar = tag as ScalarTag;
      const isTrueTag = scalar.identify?.(true) === true;
      restricted.push({
        ...scalar,
        test: isTrueTag ? TRUE_BOOL_TEST : FALSE_BOOL_TEST,
      } as ScalarTag);
      continue;
    }
    restricted.push(tag);
  }
  return restricted.concat(CUSTOM_TAGS as Tags);
}

const CFN_YAML_PARSE_OPTIONS: ParseOptions & SchemaOptions = {
  schema: 'yaml-1.1',
  customTags: restrictYaml11Tags,
  // CFn accepts duplicate map keys (last wins); the yaml default would throw.
  uniqueKeys: false,
};

export function detectTemplateFormat(text: string): TemplateFormat {
  const stripped = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const trimmed = stripped.trimStart();
  if (trimmed.length === 0) return 'json';
  const first = trimmed.charCodeAt(0);
  return first === 0x7b || first === 0x5b ? 'json' : 'yaml';
}

export function parseCfnTemplate(text: string): Record<string, unknown> {
  const format = detectTemplateFormat(text);
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let parsed: unknown;
  if (format === 'json') {
    parsed = JSON.parse(body);
  } else {
    // CFn parses YAML 1.1 (yes/on are booleans) but keeps dates, Y/N and exotic number spellings
    // as strings.
    parsed = yamlParse(body, CFN_YAML_PARSE_OPTIONS);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Template root is not an object.');
  }
  return parsed as Record<string, unknown>;
}
