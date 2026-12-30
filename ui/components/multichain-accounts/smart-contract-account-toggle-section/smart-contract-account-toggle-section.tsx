import React, { useMemo, useState } from 'react';
import { Hex } from '@metamask/utils';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { TransactionMeta } from '@metamask/transaction-controller';
import { Box } from '../../component-library';
import {
  AlignItems,
  Display,
  JustifyContent,
} from '../../../helpers/constants/design-system';
import { useI18nContext } from '../../../hooks/useI18nContext';
import { useEIP7702Networks } from '../../../pages/confirmations/hooks/useEIP7702Networks';
import { useEIP7702Account } from '../../../pages/confirmations/hooks/useEIP7702Account';
import { useBatchAuthorizationRequests } from '../../../pages/confirmations/hooks/useBatchAuthorizationRequests';
import { SmartContractAccountToggle } from '../smart-contract-account-toggle';
import Preloader from '../../ui/icon/preloader';
import {
  ACCOUNT_LIST_PAGE_ROUTE,
  DEFAULT_ROUTE,
  CONFIRM_TRANSACTION_ROUTE,
} from '../../../helpers/constants/routes';
import { unconfirmedTransactionsListSelector } from '../../../selectors';
import { setRedirectAfterDefaultPage } from '../../../ducks/history/history';
import {
  getCurrentChainId,
  getNetworkConfigurationsByChainId,
  getSelectedNetworkClientId,
} from '../../../../shared/lib/selectors/networks';
import { useOneDoSmartAccountStatus } from '../../../hooks/accounts/useOneDoSmartAccountStatus';

import { runtimeQuoteMessage } from '../../../hooks/accounts/runtime-quote-message';
import { useRuntimeQuote } from '../../../hooks/accounts/useRuntimeQuote';
import { getOneDo7702Delegate } from '../../../../shared/lib/eip7702-utils';
import { toggleNetworkMenu, getRuntimeQuote } from '../../../store/actions';
import { HEGOTA_CHAIN_ID } from '../../../../shared/lib/onedo-runtime/post-quantum';
import type { ManagementView } from '../../../pages/multichain-accounts/smart-account-page/runtime-management';
import { PostQuantumStatus } from '../../../pages/multichain-accounts/smart-account-page/post-quantum-status';
import { SetupHeading } from '../../../pages/multichain-accounts/smart-account-page/setup-heading';

type SmartContractAccountToggleSectionProps = {
  address: string;
  name?: string;
  initialPq?: boolean;
  onSetup?: () => void;
  onManage: (view: ManagementView) => void;

  returnToPage?: string; // Optional page to return to after transaction
};

export const SmartContractAccountToggleSection = ({
  address,
  returnToPage,
  name,
  initialPq,
  onSetup,
  onManage,
}: SmartContractAccountToggleSectionProps) => {
  const t = useI18nContext();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [pendingUpgrade, setPendingUpgrade] = useState(false);
  const [choice, choose] = useState<'runtime' | 'pq'>(
    initialPq ? 'pq' : 'runtime',
  );
  const targetChainId = useSelector(getCurrentChainId);
  const network = useSelector(getNetworkConfigurationsByChainId)?.[
    targetChainId
  ];
  const delegate = getOneDo7702Delegate(targetChainId);
  const { quote, recheck } = useRuntimeQuote(address, targetChainId);
  const [failed, setFailed] = useState(false);
  const clientId = useSelector(getSelectedNetworkClientId);
  const state = quote?.state;
  const locked = state === 'provisional';
  const supportsPq = Number(targetChainId) === HEGOTA_CHAIN_ID;
  const target = supportsPq && (locked || choice === 'pq') ? 'pq' : 'runtime';
  const [revoke, setRevoke] = useState(false);
  const revoking = revoke && state === 'active' && target === 'runtime';
  function badge(id: string) {
    let text;
    if (id === 'runtime' && state === 'active') {
      text = t('modeCurrent');
    } else if (id === 'runtime' && !locked && supportsPq) {
      text = t('modeRecommended');
    } else if (id === 'pq') {
      text = t('modeExperimental');
    }
    return text && <span className="runtime-setup__badge">{text}</span>;
  }
  const { upgradeAccount, downgradeAccount } = useEIP7702Account({
    chainId: targetChainId,
    clientId,
  });
  const { hasPendingRequests } = useBatchAuthorizationRequests(
    address as Hex,
    targetChainId,
  );
  const { pendingUpgradeTransaction } = useOneDoSmartAccountStatus({
    address: address as Hex,
    chainId: targetChainId,
    enabled: Boolean(delegate),
  });
  const unconfirmedTransactions = useSelector(
    unconfirmedTransactionsListSelector,
  );

  const unapproved = unconfirmedTransactions.find(
    (tx: TransactionMeta) =>
      tx.txParams?.from?.toLowerCase() === address.toLowerCase() &&
      tx.chainId === targetChainId &&
      (Boolean(tx.txParams.authorizationList?.length) ||
        (tx as TransactionMeta & { oneDoFrame?: string }).oneDoFrame ===
          'enroll'),
  );
  const waiting =
    hasPendingRequests || Boolean(pendingUpgradeTransaction || unapproved);
  const switchAccount =
    state === 'account' || state === 'contract' || state === 'other';
  const unchanged = !revoking && target === 'runtime' && state === 'active';
  const funding =
    !unchanged &&
    (state === 'fund' ||
      quote?.insufficient ||
      (target === 'pq' && quote?.pqInsufficient));
  const noFee = target === 'pq' && quote?.pqFeeUnavailable;
  const reason = noFee
    ? 'pqTxFeeUnavailable'
    : state && runtimeQuoteMessage[state];
  function notice() {
    if (waiting) {
      return t(unapproved ? 'runtimePending' : 'pqDeployPending');
    }
    if (failed) {
      return t('runtimeFailed');
    }
    if (switchAccount && reason) {
      return t(reason);
    }
    if (funding) {
      return t('runtimeFund');
    }
    if (reason && !unchanged) {
      return t(reason);
    }
    if (state === 'provisional') {
      return t('modeResume');
    }
    if (target === 'pq') {
      return t('modeFinalHint');
    }
    if (revoking) {
      return t('modeRevokeHint');
    }
    return null;
  }
  function label() {
    if (waiting) {
      return t(unapproved ? 'runtimeReview' : 'done');
    }
    if (!state || pendingUpgrade) {
      return t('loading');
    }
    if (switchAccount) {
      return t('runtimeSwitchAccount');
    }
    if (state === 'network') {
      return t('runtimeSwitch');
    }
    if (funding || noFee || state === 'retry') {
      return t('tryAgain');
    }
    if (unchanged) {
      return t('runtimeSettings');
    }
    if (revoking) {
      return t('modeRevoke');
    }
    if (target === 'pq') {
      return t('continue');
    }
    return t('runtimeEnable');
  }
  async function handleUpgradeClick() {
    if (pendingUpgrade) {
      return;
    }
    if (waiting) {
      if (!unapproved) {
        navigate(DEFAULT_ROUTE);
        return;
      }
      if (returnToPage) {
        const path =
          returnToPage === '/account-details'
            ? `${returnToPage}/${address}`
            : returnToPage;
        dispatch(setRedirectAfterDefaultPage({ path, address }));
      }
      navigate(`${CONFIRM_TRANSACTION_ROUTE}/${unapproved.id}`);
      return;
    }
    setFailed(false);
    if (switchAccount) {
      navigate(ACCOUNT_LIST_PAGE_ROUTE);
      return;
    }
    if (state === 'network') {
      dispatch(toggleNetworkMenu());
      return;
    }
    if (unchanged) {
      onManage('menu');
      return;
    }
    if (
      !delegate ||
      funding ||
      noFee ||
      !state ||
      state === 'retry' ||
      state === 'unavailable'
    ) {
      recheck();
      return;
    }
    setPendingUpgrade(true);
    try {
      const latest = await getRuntimeQuote(address, targetChainId);
      if (
        latest.state !== state ||
        latest.insufficient ||
        (target === 'pq' && (latest.pqInsufficient || latest.pqFeeUnavailable))
      ) {
        recheck();
        return;
      }
      if (state === 'ready' && target === 'runtime') {
        await upgradeAccount(address as Hex, delegate);
      } else if (revoking) {
        await downgradeAccount(address as Hex);
      } else if (
        (state === 'ready' || state === 'active' || state === 'provisional') &&
        target === 'pq'
      ) {
        onSetup?.();
      } else {
        recheck();
      }
    } catch {
      setFailed(true);
      recheck();
    } finally {
      setPendingUpgrade(false);
    }
  }
  if (state === 'permanent' && supportsPq) {
    return (
      <PostQuantumStatus
        address={address}
        backup={quote?.backup}
        onOpen={onManage}
      />
    );
  }
  const modes = [
    { id: 'runtime', title: t('runtimeOnly'), hint: t('runtimeOnlyHint') },
    { id: 'pq', title: t('runtimePqTitle'), hint: t('modePqHint') },
  ] as const;
  return (
    <>
      <SetupHeading
        title={t(
          state === 'active' || locked ? 'runtimeMode' : 'runtimeHomeHint',
        )}
        description={t('modeSubtitle')}
      />
      <div className="runtime-setup__card">
        <div className="runtime-setup__row">
          <span>
            <strong>{name || t('account')}</strong>
            <small title={address}>
              {address.slice(0, 8)}…{address.slice(-6)}
            </small>
          </span>
          <span className="runtime-setup__tag">
            {network?.name ?? targetChainId}
          </span>
        </div>
        {supportsPq ? (
          <div role="radiogroup" aria-label={t('runtimeMode')}>
            {modes.map(({ id, title, hint }) => (
              <label key={id} className="runtime-setup__row">
                <span>
                  <strong>{title}</strong>
                  {badge(id)}
                  <small>{hint}</small>
                </span>
                <input
                  type="radio"
                  name="runtimeMode"
                  value={id}
                  checked={target === id}
                  disabled={pendingUpgrade || waiting || locked}
                  onChange={() => {
                    setRevoke(false);
                    choose(id);
                    setFailed(false);
                  }}
                />
              </label>
            ))}
          </div>
        ) : (
          <div className="runtime-setup__row">
            <span>
              <strong>{t('runtimeOnly')}</strong>
              {badge('runtime')}
              <small>{t('runtimeOnlyHint')}</small>
            </span>
          </div>
        )}
      </div>
      <div role="status" className="runtime-setup__notice">
        {notice()}
      </div>
      {funding && (
        <button
          type="button"
          className="runtime-setup__link"
          onClick={() => navigator.clipboard.writeText(address)}
        >
          {t('runtimeCopy')}
        </button>
      )}
      {state === 'active' && target === 'runtime' && !waiting && (
        <button
          className="runtime-setup__link"
          type="button"
          disabled={pendingUpgrade}
          onClick={() => setRevoke(!revoking)}
        >
          {t(revoking ? 'cancel' : 'modeRevoke')}
        </button>
      )}
      <div className="runtime-setup__bottom">
        <button
          className="runtime-setup__primary"
          type="button"
          disabled={pendingUpgrade || (!state && !waiting)}
          aria-busy={pendingUpgrade || (!state && !waiting)}
          onClick={handleUpgradeClick}
          data-testid="smart-account-upgrade-button"
        >
          {label()}
        </button>
      </div>
    </>
  );
};

export function NetworkDelegations({
  address,
  returnToPage,
}: {
  address: string;
  returnToPage?: string;
}) {
  const t = useI18nContext();
  const { network7702List, pending } = useEIP7702Networks(address);
  const networkList = useMemo(() => {
    if (pending) {
      return (
        <Box
          paddingTop={12}
          paddingBottom={12}
          display={Display.Flex}
          justifyContent={JustifyContent.center}
          alignItems={AlignItems.center}
          data-testid="network-loader"
        >
          <Preloader size={24} />
        </Box>
      );
    }

    return (
      <Box>
        {network7702List.map((network) => (
          <SmartContractAccountToggle
            key={network.chainIdHex}
            networkConfig={network}
            address={address as Hex}
            returnToPage={returnToPage}
          />
        ))}
      </Box>
    );
  }, [pending, network7702List, address, returnToPage]);

  return (
    <details className="runtime-setup__card">
      <summary className="runtime-setup__row">{t('runtimeManage')}</summary>
      {networkList}
      {!pending && !network7702List.length && (
        <p>{t('runtimeNoDelegations')}</p>
      )}
    </details>
  );
}
