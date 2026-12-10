import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { View } from 'react-native';

import HomeScreen from './src/screens/HomeScreen';
import ResultsScreen from './src/screens/ResultsScreen';

export default function App() {
  const [result, setResult] = useState(null);
  return (
    <View style={{ flex: 1, backgroundColor: 'white' }}>
      <StatusBar style="dark" />
      {result ? (
        <ResultsScreen result={result} onBack={() => setResult(null)} />
      ) : (
        <HomeScreen onResult={setResult} />
      )}
    </View>
  );
}
