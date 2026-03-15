import { toNano } from '@ton/core';
import { Factory } from '../wrappers/Factory';
import { compile, NetworkProvider } from '@ton/blueprint';

export async function run(provider: NetworkProvider) {

    const code = await compile('Factory');
    const factory = Factory.createFromConfig({}, code);
    const factoryContract = provider.open(factory);

    console.log('Deploying Factory to:', factory.address.toString());

    await factoryContract.sendDeploy(
        provider.sender(),
        toNano('0.05')
    );

    await provider.waitForDeploy(factory.address);

    console.log('Factory deployed at:', factory.address.toString());
}
