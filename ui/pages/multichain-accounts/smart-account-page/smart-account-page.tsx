import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import type { TransactionMeta } from '@metamask/transaction-controller';
import { KeyringTypes } from '@metamask/keyring-controller';
import {
  ButtonIcon,
  ButtonIconSize,
  IconName,
} from '@metamask/design-system-react';
import {
  getCurrentChainId,
  getSelectedNetworkClientId,
} from '../../../../shared/lib/selectors/networks';
import { HEGOTA_CHAIN_ID } from '../../../../shared/lib/onedo-runtime/post-quantum';
import { IN_PROGRESS_TRANSACTION_STATUSES } from '../../../../shared/constants/transaction';
import { KEYRING_TYPES_SUPPORTING_7702 } from '../../../../shared/constants/keyring';
import {
  Content,
  Header,
  Page,
} from '../../../components/multichain/pages/page';
import { TextVariant } from '../../../helpers/constants/design-system';
import { runtimeTransactionError } from '../../../helpers/utils/runtime-transaction-error';
import { useI18nContext } from '../../../hooks/useI18nContext';
import { SmartContractAccountToggleSection } from '../../../components/multichain-accounts/smart-contract-account-toggle-section';
import {
  CONFIRM_TRANSACTION_ROUTE,
  DEFAULT_ROUTE,
  MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE,
  PREVIOUS_ROUTE,
} from '../../../helpers/constants/routes';
import {
  getInternalAccountByAddress,
  getTransactions,
} from '../../../selectors';
import { setRedirectAfterDefaultPage } from '../../../ducks/history/history';
import { postQuantumSummary, toggleNetworkMenu } from '../../../store/actions';
import { useConfirmationNavigation } from '../../confirmations/hooks/useConfirmationNavigation';
import { PostQuantumSetup } from './post-quantum-setup';
import { RuntimeManagement, type ManagementView } from './runtime-management';
import { SetupHeading } from './setup-heading';

export function SmartAccountPage() {
  const { address } = useParams<{ address: string }>();
  const decoded = address ? decodeURIComponent(address) : '';
  const account = useSelector((state) =>
    decoded ? getInternalAccountByAddress(state, decoded) : undefined,
  );
  const navigate = useNavigate();
  const type = account?.metadata?.keyring?.type;
  const supported = Boolean(
    type && KEYRING_TYPES_SUPPORTING_7702.includes(type as KeyringTypes),
  );
  const { search } = useLocation();
  useEffect(() => {
    if (decoded && !supported) {
      navigate(PREVIOUS_ROUTE);
    }
  }, [decoded, supported, navigate]);
  if (!supported || !decoded) {
    return null;
  }
  return (
    <RuntimePage
      key={decoded + search}
      address={decoded}
      name={account?.metadata?.name}
      search={search}
    />
  );
}

type Summary = Awaited<ReturnType<typeof postQuantumSummary>>;
export function RuntimePage({
  address,
  name,
  search,
}: {
  address: string;
  name?: string;
  search: string;
}) {
  const t = useI18nContext();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const params = new URLSearchParams(search);
  const direct = params.get('setup') === 'direct';
  const deployment = params.get('deployment');
  const resume = params.get('setup') === 'resume';
  const [setup, setSetup] = useState(Boolean(deployment) || resume);
  const [manage, setManage] = useState<ManagementView>();
  const [fromStatus, setFromStatus] = useState(false);
  const managingKeys = Boolean(manage);
  const [pendingId, setPendingId] = useState<string>();
  const [attempt, retry] = useState(0);
  const [resumeKey, setResumeKey] = useState(params.get('keyId') ?? '');
  const { confirmations, navigateToId } = useConfirmationNavigation();
  const chainId = useSelector(getCurrentChainId);
  const clientId = useSelector(getSelectedNetworkClientId) ?? chainId;
  const hegota = Number(chainId) === HEGOTA_CHAIN_ID;
  const [result, setResult] = useState<
    { client: string; summary: Summary } | { client: string; error: true }
  >();
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    if (!pendingId) {
      return undefined;
    }
    const timer = window.setTimeout(() => setDelayed(true), 20000);
    return () => window.clearTimeout(timer);
  }, [pendingId]);
  const txId = pendingId ?? (setup ? deployment : null);
  const tx = useSelector((state) =>
    txId
      ? (getTransactions(state) as TransactionMeta[]).find(
          (item) =>
            item.id === txId &&
            item.chainId === chainId &&
            item.txParams.from?.toLowerCase() === address.toLowerCase(),
        )
      : undefined,
  );
  // A receipt ends the approval flow. The Runtime screen independently
  // verifies the marker and policy, including a possible interrupted upgrade.
  useEffect(() => {
    if (
      setup &&
      hegota &&
      tx?.status === 'confirmed' &&
      tx.txReceipt?.status !== '0x0'
    ) {
      setPendingId(undefined);
      setSetup(false);
      navigate(
        `${MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE}/${encodeURIComponent(address)}`,
        { replace: true },
      );
    }
  }, [setup, hegota, tx?.status, tx?.txReceipt?.status, navigate, address]);
  const inFlight = tx && IN_PROGRESS_TRANSACTION_STATUSES.includes(tx.status);
  const summary =
    hegota && result?.client === clientId && 'summary' in result
      ? result.summary
      : null;
  useEffect(() => {
    if (!managingKeys || !hegota) {
      return undefined;
    }
    let stale = false;
    postQuantumSummary(address)
      .then((next) => {
        if (!stale) {
          setResult({ client: clientId, summary: next });
        }
      })
      .catch(() => {
        if (!stale) {
          setResult({ client: clientId, error: true });
        }
      });
    return () => {
      stale = true;
    };
  }, [address, clientId, hegota, managingKeys, attempt]);

  const resumePath = txId
    ? `${MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE}/${encodeURIComponent(address)}?setup=migrate&deployment=${encodeURIComponent(txId)}&keyId=${encodeURIComponent(resumeKey)}`
    : undefined;
  useEffect(() => {
    if (
      !pendingId ||
      !resumePath ||
      !confirmations.some((item) => item.id === pendingId)
    ) {
      return;
    }
    dispatch(setRedirectAfterDefaultPage({ path: resumePath, address }));
    navigateToId(pendingId);
  }, [pendingId, confirmations, navigateToId, address, resumePath, dispatch]);

  function refresh() {
    retry((value) => value + 1);
  }
  function back() {
    if (manage) {
      setManage(fromStatus || manage === 'menu' ? undefined : 'menu');
      setFromStatus(false);
    } else if (setup) {
      setPendingId(undefined);
      setSetup(false);
      if (deployment || resume) {
        navigate(
          `${MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE}/${encodeURIComponent(
            address,
          )}`,
          { replace: true },
        );
      }
    } else if (params.has('setup')) {
      navigate(DEFAULT_ROUTE);
    } else {
      navigate(PREVIOUS_ROUTE);
    }
  }
  function action(label: string, onClick: () => void) {
    return (
      <div className="runtime-setup__bottom">
        <button
          type="button"
          className="runtime-setup__primary"
          onClick={onClick}
        >
          {label}
        </button>
      </div>
    );
  }
  function content() {
    if (manage) {
      return (
        <>
          {hegota && result?.client === clientId && 'error' in result && (
            <button
              className="runtime-setup__link"
              type="button"
              onClick={refresh}
            >
              {t('runtimeRetry')}
            </button>
          )}
          <RuntimeManagement
            key={clientId + manage}
            view={manage}
            onOpen={setManage}
            address={address}
            permanent={Boolean(summary?.ecdsaDisabled)}
            linked={Boolean(summary?.sharing)}
            onRefresh={refresh}
          />
        </>
      );
    }
    if (setup && !hegota) {
      return (
        <>
          <SetupHeading
            title={t('pqManage')}
            description={t('runtimeHegota')}
          />
          {action(t('runtimeSwitch'), () => dispatch(toggleNetworkMenu()))}
        </>
      );
    }
    if (
      setup &&
      txId &&
      (tx?.status !== 'confirmed' || tx.txReceipt?.status === '0x0')
    ) {
      const hash = tx?.hash;
      const review = tx?.status === 'unapproved';
      let status = 'pqTxUnknown';
      if (tx?.txReceipt?.status === '0x0') {
        status = 'pqTxReverted';
      } else if (tx?.status === 'rejected') {
        status = 'pqTxCancelled';
      } else if (tx?.status === 'failed') {
        status = tx.error?.message
          ? runtimeTransactionError(tx.error.message)
          : 'pqTxStopped';
      } else if (review) {
        status = 'pqTxReview';
      } else if (inFlight && tx?.hash) {
        status = 'pqTxSubmitted';
      } else if (pendingId && !delayed && !tx) {
        status = 'pqTxReview';
      } else if (inFlight) {
        status = 'pqTxPending';
      }
      const waiting = inFlight || (pendingId && !delayed && !tx);
      const finish = waiting
        ? action(t('done'), () => navigate(DEFAULT_ROUTE))
        : action(t('runtimeMode'), back);
      return (
        <>
          <SetupHeading title={t('pqManage')} description={t(status)} />
          {hash && (
            <button
              className="runtime-setup__link"
              type="button"
              title={hash}
              onClick={() => navigator.clipboard.writeText(hash)}
            >
              {t('copyTransactionId')} · {hash.slice(0, 10)}…{hash.slice(-6)}
            </button>
          )}
          {review
            ? action(t('runtimeReview'), () => {
                dispatch(
                  setRedirectAfterDefaultPage({
                    address,
                    path: resumePath,
                  }),
                );
                navigate(`${CONFIRM_TRANSACTION_ROUTE}/${txId}`);
              })
            : finish}
        </>
      );
    }
    if (setup && !txId) {
      return (
        <PostQuantumSetup
          key={clientId}
          address={address}
          chainId={chainId}
          resumeKey={resumeKey}
          onPending={(id, keyId) => {
            setDelayed(false);
            setResumeKey(keyId);
            setPendingId(id);
          }}
          onManage={() => setManage('menu')}
        />
      );
    }
    return (
      <SmartContractAccountToggleSection
        key={clientId}
        address={address}
        name={name}
        initialPq={direct || params.get('setup') === 'migrate'}
        onSetup={() => setSetup(true)}
        onManage={(view) => {
          setFromStatus(view !== 'menu');
          setManage(view);
        }}
      />
    );
  }
  return (
    <Page>
      <Header
        textProps={{ variant: TextVariant.headingSm }}
        startAccessory={
          <ButtonIcon
            size={ButtonIconSize.Md}
            ariaLabel={t('back')}
            iconName={IconName.ArrowLeft}
            data-testid="smart-account-page-back-button"
            onClick={back}
          />
        }
        endAccessory={
          !manage && (
            <ButtonIcon
              size={ButtonIconSize.Md}
              ariaLabel={t('runtimeSettings')}
              iconName={IconName.Setting}
              data-testid="runtime-management"
              onClick={() => setManage('menu')}
            />
          )
        }
      >
        {manage ? t('runtimeSettings') : t('smartAccount')}
      </Header>
      <Content>
        <div className="runtime-setup">{content()}</div>
      </Content>
    </Page>
  );
}
