// Jest mocks for native modules pulled in by the agent/tested code.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/tmp',
  DownloadDirectoryPath: '/tmp',
  ExternalDirectoryPath: '/tmp',
  CachesDirectoryPath: '/tmp',
  exists: async () => false,
  readFile: async () => '',
  writeFile: async () => {},
  appendFile: async () => {},
  unlink: async () => {},
  mkdir: async () => {},
  readDir: async () => [],
  copyFile: async () => {},
  moveFile: async () => {},
  stat: async () => ({ size: 0 }),
}));
