/** Each recorded response matches the schema of the operation it represents. */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { Ajv, type ValidateFunction } from 'ajv';
import { parse } from 'yaml';

import { PROJECT_ROOT } from './harness.js';

type JsonObject = Record<string, unknown>;

interface Recording {
  status: number;
  headers?: Record<string, string>;
  json?: unknown;
}

const RECORDINGS_DIR = join(PROJECT_ROOT, 'test', 'recordings');
const spec = parse(
  readFileSync(
    process.env['VERIKO_TEST_SPEC'] ?? join(PROJECT_ROOT, 'spec', 'openapi.yaml'),
    'utf8',
  ),
) as JsonObject;
const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });

const OPERATION_RECORDINGS: Record<string, readonly string[]> = {
  myProfile: ['account-profile'],
  getDashboardSummary: ['dashboard-summary'],
  getMyRetryPolicy: ['account-retry-policy'],
  updateMyRetryPolicy: ['account-retry-policy-updated'],
  listPublicPlans: ['public-plans'],
  getPublicPlanComparison: ['public-plan-comparison'],
  getUserInsightsOverview: ['insights-overview'],
  getUserInsightsTrends: ['insights-trends'],
  getUserInsightsTopBanks: ['insights-top-banks'],
  getUserInsightsTopBeneficiaries: ['insights-top-beneficiaries'],
  getFinanceSummary: ['finance-summary'],
  getFinanceStatement: ['finance-statement'],
  getFinanceMonthly: ['finance-monthly'],
  getFinanceCounterparties: ['finance-counterparties'],
  getFinanceByBank: ['finance-by-bank'],
  getFinanceAccounting: ['finance-accounting'],
  getFinanceCeps: ['finance-ceps'],
  createFinanceCepExport: ['finance-cep-export-queued'],
  listFinanceCepExports: ['finance-cep-exports'],
  getFinanceCepExport: ['finance-cep-export-ready'],
  billingGetSubscription: ['billing-subscription', 'billing-subscription-checkout'],
  exportApiUsage: ['api-usage-export-csv'],
  getApiUsage: ['api-usage'],
  listApiRequests: ['api-requests'],
  listBanks: ['banks'],
  banxicoPublicStatus: ['banxico-status'],
  banxicoPublicTimeseries: ['banxico-timeseries'],
  exportBeneficiaries: ['beneficiaries-export-csv'],
  commitBeneficiaryImport: ['beneficiaries-import-committed'],
  createBeneficiaryImport: ['beneficiaries-import-created'],
  getBeneficiaryImport: ['beneficiaries-import-parsing', 'beneficiaries-import-status'],
  getBeneficiaryImportPreview: ['beneficiaries-import-preview'],
  patchBeneficiaryImportRow: ['beneficiaries-import-row-updated'],
  downloadBeneficiaryImportTemplate: ['beneficiaries-import-template'],
  listBeneficiaries: ['beneficiaries-list', 'beneficiaries-list-page1', 'beneficiaries-list-page2'],
  createBeneficiary: ['beneficiary-created', 'beneficiary-reactivated'],
  lookupBeneficiaryAccount: ['beneficiary-lookup'],
  validateAccount: ['beneficiary-validate-account'],
  updateBeneficiary: ['beneficiary-updated'],
  lookupBin: ['bin-lookup'],
  getSpeiCalendar: ['spei-calendar', 'spei-calendar-404'],
  downloadCep: ['cep-404', 'cep-pdf', 'cep-xml'],
  exportAllDeliveries: ['deliveries-export-csv'],
  deleteValidation: ['no-content'],
  getValidation: [
    'not-modified',
    'validation-purged-tombstone',
    'validation-queued-status',
    'validation-retrying',
  ],
  recheckValidation: [
    'validation-purged-410',
    'validation-recheck-returned',
    'validation-recheck-unchanged',
  ],
  prepareValidationPurge: ['validation-purge-prepare'],
  executeValidationPurge: ['validation-purge-executed'],
  cancelValidationRetries: ['retries-cancelled'],
  listValidationRetryAttempts: ['retry-attempts'],
  updateValidationRetryPolicy: ['retry-policy-updated'],
  sendCepToTelegram: ['telegram-accepted'],
  getUsageBreakdown: ['usage-breakdown'],
  getUsageHeatmap: ['usage-heatmap'],
  getUsageHistory: ['usage-history'],
  getUsageLimits: ['usage-limits'],
  getUsageSummary: ['usage-summary'],
  validateDirect: [
    'validate-401',
    'validate-409',
    'validate-422',
    'validate-429',
    'validate-429-quota',
    'validate-503',
    'validate-candidates',
    'validate-correction',
    'validate-not-found',
    'validate-queued',
    'validate-sync-deadline',
    'validate-returned',
    'validate-valid',
    'validate-valid-client-ref',
  ],
  validateOcr: [
    'validate-ocr',
    'validate-ocr-conflict',
    'validate-ocr-not-retained',
    'validate-ocr-truncated',
  ],
  getValidationImage: ['validation-image', 'validation-image-pdf'],
  listValidations: ['validations-empty', 'validations-page1', 'validations-page2'],
  exportValidations: ['validations-export-csv', 'validations-export-xlsx'],
  validationStats: ['validations-stats'],
  createWebhook: ['webhook-created'],
  listAllDeliveries: ['webhook-deliveries', 'webhook-deliveries-page1', 'webhook-deliveries-page2'],
  regenerateWebhookSecret: ['webhook-secret-rotated'],
  sendWebhookTest: ['webhook-test-failed', 'webhook-test-ok'],
  updateWebhook: ['webhook-updated'],
  listWebhooks: ['webhooks-list', 'webhooks-list-page1', 'webhooks-list-page2'],
};

// These are incoming bodies to test the signature and the parser, not responses of an operation.
const NON_RESPONSE_RECORDINGS = new Set([
  'webhook-retry-resolved',
  'webhook-validation-completed',
  'webhook-validation-banxico-confirmed',
  'webhook-validation-client-ref',
  'webhook-validation-not-found',
  'webhook-validation-returned',
]);

function asObject(value: unknown, message = 'an object was expected'): JsonObject {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), message);
  return value as JsonObject;
}

function resolve(node: JsonObject): JsonObject {
  const reference = node['$ref'];
  if (typeof reference !== 'string') return node;
  let current: unknown = spec;
  for (const part of reference.replace(/^#\//, '').split('/')) {
    const key = part.replaceAll('~1', '/').replaceAll('~0', '~');
    current = asObject(current)[key];
  }
  return asObject(current, `the spec does not resolve ${reference}`);
}

function operations(): JsonObject[] {
  const paths = asObject(spec['paths']);
  return Object.values(paths).flatMap((value) => {
    const item = asObject(value);
    return ['get', 'post', 'put', 'patch', 'delete']
      .map((method) => item[method])
      .filter((operation): operation is JsonObject => operation !== undefined)
      .map((operation) => asObject(operation));
  });
}

function operationById(operationId: string): JsonObject {
  const operation = operations().find((candidate) => candidate['operationId'] === operationId);
  assert.ok(operation, `the spec does not declare ${operationId}`);
  return operation;
}

function responseSchema(operationId: string, recording: Recording): JsonObject | undefined {
  const responses = asObject(operationById(operationId)['responses']);
  const response = resolve(asObject(responses[String(recording.status)]));
  if (recording.json === undefined) return undefined;
  const contentType = Object.entries(recording.headers ?? {})
    .find(([name]) => name.toLowerCase() === 'content-type')?.[1]
    .split(';', 1)[0];
  assert.ok(contentType, `${operationId} does not declare the type of the recording`);
  const content = asObject(response['content']);
  const media = asObject(content[contentType], `${operationId} does not declare ${contentType}`);
  return asObject(media['schema']);
}

function validatorFor(schema: JsonObject): ValidateFunction {
  const document = structuredClone(spec);
  document['$schema'] = 'http://json-schema.org/draft-07/schema#';
  document['x-recording-schema'] = schema;
  document['$ref'] = '#/x-recording-schema';
  return ajv.compile(document);
}

function applicableSchemas(schema: JsonObject, value: unknown): JsonObject[] {
  const resolved = resolve(schema);
  const schemas = [resolved];
  for (const part of (resolved['allOf'] as unknown[] | undefined) ?? []) {
    schemas.push(...applicableSchemas(asObject(part), value));
  }
  for (const keyword of ['oneOf', 'anyOf']) {
    for (const candidate of (resolved[keyword] as unknown[] | undefined) ?? []) {
      const child = asObject(candidate);
      if (validatorFor(child)(value)) schemas.push(...applicableSchemas(child, value));
    }
  }
  return schemas;
}

/**
 * What the 1.212.1 contract adds and the bundled spec may not declare yet.
 *
 * The recordings follow 1.212.1, so they carry these; the check tolerates them only while
 * the bundled spec lacks them, and demands them once it declares them.
 *
 * Each entry is a pattern over the path of the field.
 */
const AHEAD_OF_BUNDLED_SPEC: readonly RegExp[] = [
  // The notice of the field-name change (`FieldNamesNotice`), in the `meta` of the seven operations.
  /\.meta\.field_names_notice(\.|$)/,
  // What the purge counts since 1.212.1.
  /^validation-purge-executed\.data\.attributes\.deleted\.(trace_events|exchange_summaries|residual_check)(\.|$)/,
];

const BUNDLED_SPEC_HAS_NOTICE = JSON.stringify(spec).includes('"FieldNamesNotice"');

function tolerated(path: string): boolean {
  if (BUNDLED_SPEC_HAS_NOTICE) return false;
  return AHEAD_OF_BUNDLED_SPEC.some((pattern) => pattern.test(path));
}

function assertOnlyDeclared(value: unknown, source: JsonObject | JsonObject[], path = '$'): void {
  const sources = Array.isArray(source) ? source : [source];
  const schemas = sources.flatMap((schema) => applicableSchemas(schema, value));
  if (Array.isArray(value)) {
    const items = schemas.flatMap((schema) => (schema['items'] ? [asObject(schema['items'])] : []));
    value.forEach((item, index) => {
      assertOnlyDeclared(item, items, `${path}[${String(index)}]`);
    });
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, childValue] of Object.entries(value)) {
    const declared = schemas.flatMap((schema) => {
      const properties = asObject(schema['properties'] ?? {});
      return properties[key] ? [asObject(properties[key])] : [];
    });
    const allowsExtra = schemas.some((schema) => {
      const extra = schema['additionalProperties'];
      return extra === true || Boolean(extra && typeof extra === 'object');
    });
    assert.ok(
      declared.length > 0 || allowsExtra || tolerated(`${path}.${key}`),
      `${path}.${key} does not exist in the spec`,
    );
    if (declared.length > 0) assertOnlyDeclared(childValue, declared, `${path}.${key}`);
  }
}

function recordingCases(): Array<[string, string]> {
  return Object.entries(OPERATION_RECORDINGS).flatMap(([operationId, recordings]) =>
    recordings.map((recording): [string, string] => [operationId, recording]),
  );
}

function loadRecording(name: string): Recording {
  return JSON.parse(readFileSync(join(RECORDINGS_DIR, `${name}.json`), 'utf8')) as Recording;
}

describe('the recordings follow the spec', () => {
  it('each has a contract or is an incoming body', () => {
    const mapped = new Set(recordingCases().map(([, recording]) => recording));
    for (const recording of NON_RESPONSE_RECORDINGS) mapped.add(recording);
    const present = readdirSync(RECORDINGS_DIR)
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.replace(/\.json$/, ''));

    assert.deepEqual([...mapped].sort(), present.sort());
  });

  for (const [operationId, name] of recordingCases()) {
    it(`${name}: ${operationId}`, () => {
      const recording = loadRecording(name);
      const schema = responseSchema(operationId, recording);
      if (!schema) return;
      const validate = validatorFor(schema);

      assert.ok(validate(recording.json), `${name}: ${ajv.errorsText(validate.errors)}`);
      assertOnlyDeclared(recording.json, schema, name);
    });
  }
});
