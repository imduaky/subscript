/**
 * Entry point bundled into `src/sandbox/generated/sandbox-libs.bundle.js`
 * and evaluated inside each `isolated-vm` context.
 *
 * Exposes pure-JS utility libraries on `globalThis.__SUBSCRIPT_LIBS`.
 */

import * as yamlRaw from 'js-yaml';
import * as ipAddressRaw from 'ip-address';
import * as cidrToolsRaw from 'cidr-tools';
import * as jsoncRaw from 'jsonc-parser';
import * as region from './region.js';

// Strip js-yaml v4's deprecated throwing stubs (safeLoad, safeLoadAll, safeDump)
const yaml = {
  load: yamlRaw.load,
  loadAll: yamlRaw.loadAll,
  dump: yamlRaw.dump,
  Type: yamlRaw.Type,
  Schema: yamlRaw.Schema,
  FAILSAFE_SCHEMA: yamlRaw.FAILSAFE_SCHEMA,
  JSON_SCHEMA: yamlRaw.JSON_SCHEMA,
  CORE_SCHEMA: yamlRaw.CORE_SCHEMA,
  DEFAULT_SCHEMA: yamlRaw.DEFAULT_SCHEMA,
  YAMLException: yamlRaw.YAMLException,
  types: yamlRaw.types,
};

const ipAddress = {
  Address4: ipAddressRaw.Address4,
  Address6: ipAddressRaw.Address6,
  AddressError: ipAddressRaw.AddressError,
  v6: ipAddressRaw.v6,
};

const cidrTools = {
  containsCidr: cidrToolsRaw.containsCidr,
  excludeCidr: cidrToolsRaw.excludeCidr,
  expandCidr: cidrToolsRaw.expandCidr,
  mergeCidr: cidrToolsRaw.mergeCidr,
  normalizeCidr: cidrToolsRaw.normalizeCidr,
  overlapCidr: cidrToolsRaw.overlapCidr,
  parseCidr: cidrToolsRaw.parseCidr,
};

const jsonc = {
  parse: jsoncRaw.parse,
  parseTree: jsoncRaw.parseTree,
  stripComments: jsoncRaw.stripComments,
  format: jsoncRaw.format,
  modify: jsoncRaw.modify,
  applyEdits: jsoncRaw.applyEdits,
  findNodeAtLocation: jsoncRaw.findNodeAtLocation,
  getNodeValue: jsoncRaw.getNodeValue,
  printParseErrorCode: jsoncRaw.printParseErrorCode,
  ParseErrorCode: jsoncRaw.ParseErrorCode,
  SyntaxKind: jsoncRaw.SyntaxKind,
  visit: jsoncRaw.visit,
};

globalThis.__SUBSCRIPT_LIBS = {
  yaml,
  ipAddress,
  cidrTools,
  jsonc,
  region,
};
