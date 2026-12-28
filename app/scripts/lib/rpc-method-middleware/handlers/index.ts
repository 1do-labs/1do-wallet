import postQuantumAccounts from './post-quantum-accounts';
import postQuantumApp from './post-quantum-app';
import postQuantumPayment from './post-quantum-payment';
import addEthereumChain from './add-ethereum-chain';
import ethAccounts from './eth-accounts';
import getProviderState from './get-provider-state';
import requestAccounts from './request-accounts';
import sendMetadata from './send-metadata';
import switchEthereumChain from './switch-ethereum-chain';
import watchAsset from './watch-asset';

export const handlers = [
  addEthereumChain,
  getProviderState,
  sendMetadata,
  watchAsset,
];

export const eip1193OnlyHandlers = [
  postQuantumAccounts,
  postQuantumPayment,
  postQuantumApp,
  switchEthereumChain,
  ethAccounts,
  requestAccounts,
];

export const ethAccountsHandler = ethAccounts;
