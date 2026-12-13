/* ═══════════════════════════════════════════════════
   OWNLY — Contract Integration
   ═══════════════════════════════════════════════════ */
import { Contract, JsonRpcProvider, JsonRpcSigner, Interface, parseEther, parseUnits } from 'ethers';
import { CHAIN_ID, CONTRACT_ADDRESSES } from './constants';

// Minimal ABI for OwnlyProperty functions used by the frontend
const OWNLY_PROPERTY_ABI = [
  'function invest(uint256 propertyId) payable',
  'function claimRent(uint256 propertyId)',
  'function getPropertyTokenBalance(uint256 propertyId, address investor) view returns (uint256)',
  'function getPropertyDetails(uint256 propertyId) view returns (tuple(uint256 totalTokens, uint256 tokenPrice, uint256 tokensSold, bool active))',
  'function propertyCount() view returns (uint256)',
  'function properties(uint256) view returns (string name, string location, uint256 dbPropertyId, uint256 totalValue, uint256 totalTokens, uint256 totalRaised, address tokenAddress, bool isActive, bool isSold, uint256 saleAmount, uint256 createdAt)',
  'function totalRentPerToken(uint256 propertyId) view returns (uint256)',
  'function rentPerTokenClaimed(uint256 propertyId, address investor) view returns (uint256)',
];

const propertyInterface = new Interface(OWNLY_PROPERTY_ABI);

export function getPropertyContract(signer: JsonRpcSigner) {
  return new Contract(
    CONTRACT_ADDRESSES.OwnlyProperty,
    OWNLY_PROPERTY_ABI,
    signer
  );
}

/**
 * Invest on-chain by sending MATIC to the smart contract.
 * Sends direct transaction payload to MetaMask without extra RPC block polling.
 */
export async function investOnChain(
  signer: JsonRpcSigner,
  dbPropertyId: number,
  amountInEth: string,
  onChainPropertyId?: number | null,
  tokensToBuy?: number
) {
  const onChainId = onChainPropertyId || 0;

  if (!onChainId) {
    throw new Error('Property on-chain ID not found.');
  }

  const network = await signer.provider?.getNetwork();
  if (network && Number(network.chainId) !== CHAIN_ID) {
    throw new Error(`Wrong network (Chain ID ${network.chainId}). Please switch MetaMask to Polygon Amoy Testnet (Chain ID ${CHAIN_ID}).`);
  }

  // Compute exact MATIC value from the property's on-chain NAV (supports both 1 MATIC and 0.001 MATIC properties)
  const readProvider = new JsonRpcProvider('https://polygon-amoy-bor-rpc.publicnode.com', CHAIN_ID, { staticNetwork: true });
  let valueWei = parseEther(amountInEth);
  if (tokensToBuy && tokensToBuy > 0) {
    try {
      const readContract = new Contract(CONTRACT_ADDRESSES.OwnlyProperty, OWNLY_PROPERTY_ABI, readProvider);
      const prop = await readContract.properties(onChainId);
      const totalVal = BigInt(prop.totalValue);
      const totalTok = BigInt(prop.totalTokens);
      if (totalTok > BigInt(0) && totalVal > BigInt(0)) {
        const navWei = totalVal / totalTok;
        // Add 5% buffer to cover the 2% platform fee + rounding
        valueWei = (navWei * BigInt(tokensToBuy) * BigInt(105)) / BigInt(100);
      }
    } catch {
      // Fall back to amountInEth (0.00105 MATIC/token) if read RPC is temporarily unavailable
    }
  }

  // Fetch live Amoy fee data so maxFeePerGas is never below baseFee + 25 Gwei min tip
  let maxPriorityFeePerGas = parseUnits('35', 'gwei');
  let maxFeePerGas = parseUnits('100', 'gwei');
  try {
    const feeData = await readProvider.getFeeData();
    if (feeData.maxPriorityFeePerGas && feeData.maxPriorityFeePerGas > maxPriorityFeePerGas) {
      maxPriorityFeePerGas = feeData.maxPriorityFeePerGas;
    }
    if (feeData.maxFeePerGas && feeData.maxFeePerGas > maxFeePerGas) {
      maxFeePerGas = (feeData.maxFeePerGas * BigInt(120)) / BigInt(100);
    }
  } catch {
    // Use safe 35 Gwei tip / 100 Gwei max fee defaults
  }

  const encodedData = propertyInterface.encodeFunctionData('invest', [onChainId]);

  // Send transaction payload directly to MetaMask
  const tx = await signer.sendTransaction({
    to: CONTRACT_ADDRESSES.OwnlyProperty,
    data: encodedData,
    value: valueWei,
    gasLimit: 300000,
    maxPriorityFeePerGas,
    maxFeePerGas,
  });

  // Poll confirmation via reliable publicnode RPC (avoids MetaMask RPC timeouts)
  const receipt = await readProvider.waitForTransaction(tx.hash, 1, 90000);
  return receipt;
}

/**
 * Claim accumulated INRC rent for a property.
 * Investor calls this — they pay their own gas.
 */
export async function claimRentOnChain(
  signer: JsonRpcSigner,
  onChainPropertyId: number
) {
  const contract = getPropertyContract(signer);
  const tx = await contract.claimRent(onChainPropertyId);
  const receipt = await tx.wait();
  return receipt;
}

/**
 * Check how much INRC rent an investor can claim for a property.
 * Returns the claimable amount as a string (in wei — divide by 1e18 for INRC).
 */
export async function getClaimableRent(
  signer: JsonRpcSigner,
  onChainPropertyId: number,
  investorAddress: string
): Promise<string> {
  const contract = getPropertyContract(signer);
  
  // Get the token address for this property
  const prop = await contract.properties(onChainPropertyId);
  const tokenAbi = ['function balanceOf(address) view returns (uint256)'];
  const token = new Contract(prop.tokenAddress, tokenAbi, signer);
  
  const balance = await token.balanceOf(investorAddress);
  const totalRent = await contract.totalRentPerToken(onChainPropertyId);
  const claimed = await contract.rentPerTokenClaimed(onChainPropertyId, investorAddress);
  
  // Claimable = (balance * totalRent / 1e18) - claimed
  const entitled = (BigInt(balance) * BigInt(totalRent)) / BigInt(1e18.toString());
  const claimable = entitled - BigInt(claimed);
  
  return claimable.toString();
}
