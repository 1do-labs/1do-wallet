import {
  concatHex,
  encodeAbiParameters,
  getAddress,
  getCreate2Address,
  keccak256,
  padHex,
  sliceHex,
  type Address,
  type Hex,
} from 'viem';
import template from './pq-template.json';
import { HEGOTA_RUNTIME } from './deployment-manifest';
import { verifyOneDoRuntimeDeployment } from './verify-deployment';
import {
  readPostQuantumPolicy,
  requireHegota,
  validatePostQuantumPublicKey,
} from './post-quantum';
import {
  PQ_PAYMENT_DEPLOYMENTS,
  type PaymentDeployment,
} from './post-quantum-payment-rpc';

type Provider = {
  request(request: { method: string; params: unknown[] }): Promise<unknown>;
};

export function directDeployment(wallet: Address): PaymentDeployment {
  const address = padHex(getAddress(wallet)).slice(2);
  let { runtime } = template;
  for (const offset of template.self) {
    const index = 2 + offset * 2;
    runtime = runtime.slice(0, index) + address + runtime.slice(index + 64);
  }
  return {
    codeHash: keccak256(runtime as Hex),
    verifier: getAddress(template.verifier),
    verifierCodeHash: template.verifierCodeHash as Hex,
  };
}

export function accountPlan(key: Hex) {
  validatePostQuantumPublicKey(key);
  const factory = getAddress(template.factory);
  const salt = template.salt as Hex;
  const args = encodeAbiParameters(
    [
      { type: 'address' },
      { type: 'address' },
      { type: 'bytes32' },
      { type: 'bytes32' },
    ],
    [
      getAddress(template.registry),
      getAddress(template.verifier),
      padHex(sliceHex(key, 0, 20), { dir: 'right' }),
      padHex(sliceHex(key, 20), { dir: 'right' }),
    ],
  );
  const bytecode = concatHex([template.creationCode as Hex, args]);
  const account = getCreate2Address({ from: factory, salt, bytecode });
  return {
    account,
    to: factory,
    data: concatHex([salt, bytecode]),
    value: '0x0' as const,
  };
}

async function verifyCode(
  provider: Provider,
  address: Address,
  expected: string,
) {
  const code = await provider.request({
    method: 'eth_getCode',
    params: [address, 'latest'],
  });
  if (
    typeof code !== 'string' ||
    code === '0x' ||
    keccak256(code as Hex) !== expected
  ) {
    throw new Error('post_quantum_code_mismatch');
  }
}

export async function verifyDirectAccount(
  provider: Provider,
  address: Address,
) {
  const pin =
    PQ_PAYMENT_DEPLOYMENTS[address.toLowerCase()] ?? directDeployment(address);
  const [policy] = await Promise.all([
    readPostQuantumPolicy(provider, address),
    verifyCode(provider, address, pin.codeHash),
    verifyCode(provider, pin.verifier, pin.verifierCodeHash),
  ]);
  if (
    policy.verifier.toLowerCase() !== pin.verifier.toLowerCase() ||
    !/^0x0{40}$/iu.test(policy.ecdsaSigner)
  ) {
    throw new Error('post_quantum_policy_mismatch');
  }
  return policy;
}

export async function verifyWalletAccount(
  provider: Provider,
  address: Address,
) {
  const code = await provider.request({
    method: 'eth_getCode',
    params: [address, 'latest'],
  });
  if (typeof code !== 'string' || !/^0xef01/iu.test(code)) {
    return verifyDirectAccount(provider, address);
  }
  // readPostQuantumPolicy derives the implementation pin from the embedded,
  // reviewed migration template and requires the permanent ef0101 indicator.
  const policy = await readPostQuantumPolicy(provider, address);
  const pin = directDeployment(address);
  await verifyCode(provider, pin.verifier, pin.verifierCodeHash);
  if (
    !policy.delegation?.ecdsaDisabled ||
    policy.verifier.toLowerCase() !== pin.verifier.toLowerCase() ||
    !/^0x0{40}$/iu.test(policy.ecdsaSigner)
  ) {
    throw new Error('post_quantum_policy_mismatch');
  }
  return policy;
}

export async function prepareDeployment(
  provider: Provider,
  from: Address,
  key: Hex,
) {
  requireHegota(
    Number(await provider.request({ method: 'eth_chainId', params: [] })),
  );
  const { account, ...tx } = accountPlan(key);
  const [status, existing] = await Promise.all([
    verifyOneDoRuntimeDeployment(provider, HEGOTA_RUNTIME),
    provider.request({ method: 'eth_getCode', params: [account, 'latest'] }),
    verifyCode(provider, tx.to, template.factoryHash),
    verifyCode(
      provider,
      getAddress(template.verifier),
      template.verifierCodeHash,
    ),
  ]);
  if (status.status !== 'trusted') {
    throw new Error('post_quantum_runtime_unavailable');
  }
  if (existing !== '0x') {
    const policy = await verifyDirectAccount(provider, account);
    if (policy.key.toLowerCase() !== key.toLowerCase()) {
      throw new Error('post_quantum_key_mismatch');
    }
    return { account };
  }
  const transaction = { ...tx, from };
  const predicted = await provider.request({
    method: 'eth_call',
    params: [transaction, 'latest'],
  });
  if (
    typeof predicted !== 'string' ||
    predicted.toLowerCase() !== account.toLowerCase()
  ) {
    throw new Error('post_quantum_simulation_failed');
  }
  return { account, transaction };
}
