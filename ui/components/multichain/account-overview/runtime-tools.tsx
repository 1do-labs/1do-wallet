import React, { useMemo } from 'react';
import {
  Icon,
  IconName,
  IconSize,
  Text,
  TextColor,
  TextVariant,
} from '@metamask/design-system-react';
import { ORIGIN_METAMASK } from '@metamask/controller-utils';
import type { KeyringTypes } from '@metamask/keyring-controller';
import type { TransactionMeta } from '@metamask/transaction-controller';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import {
  getSelectedInternalAccount,
  getTransactions,
} from '../../../selectors';
import { migrationDeploymentKey } from '../../../../shared/lib/onedo-runtime/pq-migration';
import { HEGOTA_CHAIN_ID } from '../../../../shared/lib/onedo-runtime/post-quantum';
import { getCurrentChainId } from '../../../../shared/lib/selectors/networks';
import { KEYRING_TYPES_SUPPORTING_7702 } from '../../../../shared/constants/keyring';
import { IN_PROGRESS_TRANSACTION_STATUSES } from '../../../../shared/constants/transaction';
import {
  ACCOUNT_LIST_PAGE_ROUTE,
  CONFIRM_TRANSACTION_ROUTE,
  MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE,
} from '../../../helpers/constants/routes';
import { toggleNetworkMenu } from '../../../store/actions';
import { useI18nContext } from '../../../hooks/useI18nContext';
import { useRuntimeQuote } from '../../../hooks/accounts/useRuntimeQuote';
import {
  RuntimeActivationButton,
  OneDoWalletAvatar,
} from '../app-header/smart-account-header-button';
import {
  APP_BASE_URL,
  getRuntimeAppUrl,
  getRuntimeAppsForSurface,
} from './runtime-app-registry';
import {
  SessionPayIcon,
  NFTMarketVoxelDart,
  WillMonolith,
  FlashLoanPower,
  DexPixel,
  GiftIcon,
  PayIcon,
  RedPacketIcon,
} from './runtime-tab-icons';

const walletRuntimeApps = getRuntimeAppsForSurface('wallet').filter(
  (app) => app.id !== 'settings',
);
// Built-in transfers are available as soon as Runtime is active.
const builtInApps = new Set(['redpacket', 'gift', 'pay']);

const ICON_BY_APP_ID = {
  redpacket: RedPacketIcon,
  gift: GiftIcon,
  pay: PayIcon,
  dex: DexPixel,
  nftmarket: NFTMarketVoxelDart,
  flashloan: FlashLoanPower,
  will: WillMonolith,
  sessionpay: SessionPayIcon,
} as const;

const modes = {
  ready: {
    label: 'runtimeHomeHint',
    hint: 'runtimeHomeHint',
  },
  active: { label: 'runtimeOnly', hint: 'runtimeOnly' },
  permanent: { label: 'runtimePqTitle', hint: 'runtimePqTitle' },
  provisional: {
    label: 'runtimeHomeResume',
    hint: 'modeResume',
  },
  pending: { label: 'pending', hint: 'runtimePending' },
  checking: { label: 'loading', hint: 'loading' },
  retry: { label: 'tryAgain', hint: 'runtimeRetry' },
  network: {
    label: 'runtimeHomeHint',
    hint: 'runtimeNetwork',
  },
  unsupported: {
    label: 'runtimeSwitchAccount',
    hint: 'runtimeUnsupported',
  },
  account: {
    label: 'runtimeSwitchAccount',
    hint: 'runtimeAccount',
  },
  contract: {
    label: 'runtimeSwitchAccount',
    hint: 'runtimeContract',
  },
  other: {
    label: 'runtimeSwitchAccount',
    hint: 'runtimeOther',
  },
} as const;

export const RuntimeTools = () => {
  const t = useI18nContext();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { address, metadata } = useSelector(getSelectedInternalAccount) ?? {};
  const chainId = useSelector(getCurrentChainId);
  const supported = KEYRING_TYPES_SUPPORTING_7702.includes(
    metadata?.keyring?.type as KeyringTypes,
  );
  const transactions = useSelector(getTransactions) as TransactionMeta[];
  const authorization = useMemo(
    () =>
      transactions.findLast(
        (tx) =>
          tx.chainId === chainId &&
          tx.origin === ORIGIN_METAMASK &&
          tx.txParams?.from?.toLowerCase() === address?.toLowerCase() &&
          Boolean(tx.txParams?.authorizationList?.length),
      ),
    [address, chainId, transactions],
  );
  const deployment = useMemo(() => {
    if (!address || Number(chainId) !== HEGOTA_CHAIN_ID) {
      return undefined;
    }
    return transactions.findLast(
      (tx) =>
        tx.chainId === chainId &&
        tx.origin === ORIGIN_METAMASK &&
        tx.txParams?.from?.toLowerCase() === address.toLowerCase() &&
        ((tx.status === 'confirmed' && tx.txReceipt?.status === '0x1') ||
          IN_PROGRESS_TRANSACTION_STATUSES.includes(tx.status)) &&
        Boolean(
          migrationDeploymentKey(address, tx.txParams.to, tx.txParams.data),
        ),
    );
  }, [address, chainId, transactions]);
  const pending =
    authorization &&
    IN_PROGRESS_TRANSACTION_STATUSES.includes(authorization.status);
  const { quote, recheck } = useRuntimeQuote(
    address ?? '',
    chainId,
    undefined,
    {
      statusOnly: true,
      enabled: supported && Boolean(address?.startsWith('0x')) && !pending,
      revision: [
        authorization?.id,
        authorization?.status,
        deployment?.id,
        deployment?.status,
      ].join('/'),
    },
  );
  if (!address?.startsWith('0x')) {
    return null;
  }

  function getMode() {
    if (!supported) {
      return 'unsupported';
    }
    if (pending) {
      return 'pending';
    }
    if (!quote) {
      return 'checking';
    }
    if (quote.state === 'fund') {
      return 'ready';
    }
    return quote.state === 'key' ? 'provisional' : quote.state;
  }
  const mode = getMode();
  const badge = modes[mode];
  const hint = t(badge.hint);
  const hasApps = mode === 'active' || mode === 'permanent';
  const visibleRuntimeApps = walletRuntimeApps.filter(
    ({ id }) => builtInApps.has(id) || quote?.enabledApps?.includes(id),
  );
  const showOriginalActivateButton = [
    'ready',
    'checking',
    'pending',
    'network',
  ].includes(mode);

  const openRuntime = () => {
    if (mode === 'retry') {
      recheck();
    } else if (mode === 'network') {
      dispatch(toggleNetworkMenu());
    } else if (['account', 'contract', 'other', 'unsupported'].includes(mode)) {
      navigate(ACCOUNT_LIST_PAGE_ROUTE);
    } else if (authorization?.status === 'unapproved') {
      navigate(`${CONFIRM_TRANSACTION_ROUTE}/${authorization.id}`);
    } else {
      navigate(
        `${MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE}/${encodeURIComponent(address)}`,
      );
    }
  };

  return (
    <section className="runtime-tools" data-testid="runtime-tools">
      {mode !== 'network' && (
        <div className="runtime-tools__header">
          {hasApps ? (
            <button
              type="button"
              className={`runtime-tools__status runtime-tools__status--${mode}`}
              data-testid="smart-account-header-button"
              title={hint}
              aria-label={hint}
              onClick={openRuntime}
            >
              {mode === 'active' ? (
                <span className="runtime-tools__account-mark">
                  <OneDoWalletAvatar />
                </span>
              ) : (
                <svg
                  className="runtime-tools__quantum-mark"
                  viewBox="0 0 32 32"
                  role="img"
                  aria-label={hint}
                  data-testid="runtime-quantum-mark"
                >
                  <path
                    d="M16 2.4 27 6.7v6.1c0 7.2-4 12.6-11 16.8-7-4.2-11-9.6-11-16.8V6.7z"
                    fill="url(#runtime-quantum-shield)"
                  />
                  <path
                    d="M6.3 9.2 16 5.4l9.7 3.8v3.8c0 5.8-3.3 10.2-9.7 14-6.4-3.8-9.7-8.2-9.7-14z"
                    fill="none"
                    stroke="white"
                    strokeOpacity=".78"
                    strokeWidth="1.1"
                  />
                  <ellipse
                    cx="16"
                    cy="15.1"
                    rx="7.5"
                    ry="2.8"
                    fill="none"
                    stroke="white"
                    strokeWidth="1.15"
                    transform="rotate(43 16 15.1)"
                  />
                  <ellipse
                    cx="16"
                    cy="15.1"
                    rx="7.5"
                    ry="2.8"
                    fill="none"
                    stroke="white"
                    strokeWidth="1.15"
                    transform="rotate(-43 16 15.1)"
                  />
                  <circle cx="16" cy="15.1" r="1.4" fill="white" />
                  <defs>
                    <linearGradient
                      id="runtime-quantum-shield"
                      x1="4"
                      y1="3"
                      x2="27"
                      y2="28"
                      gradientUnits="userSpaceOnUse"
                    >
                      <stop stopColor="rgb(239, 173, 197)" />
                      <stop offset=".56" stopColor="rgb(201, 109, 155)" />
                      <stop offset="1" stopColor="rgb(139, 73, 125)" />
                    </linearGradient>
                  </defs>
                </svg>
              )}
              <span>{t('runtime')}</span>
            </button>
          ) : (
            <Text variant={TextVariant.BodySm} color={TextColor.TextDefault}>
              {t('runtime')}
            </Text>
          )}
          {mode === 'active' && deployment && (
            <button
              type="button"
              className="runtime-tools__message"
              data-testid="runtime-resume-deployment"
              onClick={() =>
                navigate(
                  `${MULTICHAIN_SMART_ACCOUNT_PAGE_ROUTE}/${encodeURIComponent(address)}?setup=migrate&deployment=${encodeURIComponent(deployment.id)}`,
                )
              }
            >
              <span>
                {t(
                  deployment.status === 'confirmed'
                    ? 'runtimeFinishPq'
                    : 'runtimePendingPq',
                )}
              </span>
              <Icon
                name={IconName.ArrowRight}
                size={IconSize.Sm}
                aria-hidden="true"
              />
            </button>
          )}
        </div>
      )}
      {!hasApps && showOriginalActivateButton && (
        <RuntimeActivationButton
          visibleLabel={t(badge.label)}
          description={
            mode === 'network' ? t('runtimeChooseNetwork') : undefined
          }
          busy={mode === 'checking' || mode === 'pending'}
          onClick={openRuntime}
        />
      )}
      {!hasApps && !showOriginalActivateButton && (
        <button
          type="button"
          className="runtime-tools__message"
          data-testid="runtime-tools-message"
          aria-label={hint}
          onClick={openRuntime}
        >
          <span>{t(badge.label)}</span>
          <Icon
            name={IconName.ArrowRight}
            size={IconSize.Sm}
            aria-hidden="true"
          />
        </button>
      )}
      {hasApps && (
        <div className="runtime-tools__grid" id="runtime-apps-grid">
          {visibleRuntimeApps.map((app) => {
            const AppIcon =
              ICON_BY_APP_ID[app.id as keyof typeof ICON_BY_APP_ID];
            if (!AppIcon) {
              return null;
            }
            return (
              <button
                type="button"
                key={app.id}
                className="runtime-tools__item"
                data-testid={`runtime-tool-${app.id}`}
                onClick={() =>
                  global.platform.openTab({ url: getRuntimeAppUrl(app) })
                }
              >
                <span className="runtime-tools__icon-frame">
                  <AppIcon
                    aria-hidden="true"
                    className={`runtime-tools__icon runtime-tools__icon--${app.id}`}
                  />
                </span>
                <span className="runtime-tools__label">{app.label}</span>
              </button>
            );
          })}
          {visibleRuntimeApps.length < walletRuntimeApps.length && (
            <button
              type="button"
              className="runtime-tools__item"
              data-testid="runtime-add-app"
              onClick={() => global.platform.openTab({ url: APP_BASE_URL })}
            >
              <span className="runtime-tools__icon-frame">
                <svg
                  className="runtime-tools__add"
                  viewBox="0 0 32 32"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 11V9a3 3 0 0 1 2.4-3l15-3a2 2 0 0 1 2.4 2v3" />
                  <rect x="4" y="8" width="24" height="20" rx="5" />
                  <path d="M11.5 18h9M16 13.5v9" />
                </svg>
              </span>
              <span className="runtime-tools__label">{t('runtimeAddApp')}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
};
