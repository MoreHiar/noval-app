const { withDangerousMod } = require('expo/config-plugins');
const fs = require('node:fs/promises');
const path = require('node:path');

// Generated android/ files stay disposable; opt in only during a local build.
module.exports = config => withDangerousMod(config, ['android', async config => {
  if (process.env.NOVAL_GRADLE_MIRROR !== 'tencent') return config;
  const file = path.join(config.modRequest.platformProjectRoot, 'gradle/wrapper/gradle-wrapper.properties');
  const source = await fs.readFile(file, 'utf8');
  const match = source.match(/^distributionUrl=.*\/(gradle-[\w.-]+\.zip)\s*$/m);
  if (!match) throw new Error('Cannot determine the generated Gradle distribution');
  let value = source.replace(/^distributionUrl=.*$/m, `distributionUrl=https\\://mirrors.cloud.tencent.com/gradle/${match[1]}`);
  if (match[1] === 'gradle-9.4.1-bin.zip' && !/^distributionSha256Sum=/m.test(value)) {
    value += '\ndistributionSha256Sum=2ab2958f2a1e51120c326cad6f385153bb11ee93b3c216c5fccebfdfbb7ec6cb\n';
  }
  await fs.writeFile(file, value);
  return config;
}]);
