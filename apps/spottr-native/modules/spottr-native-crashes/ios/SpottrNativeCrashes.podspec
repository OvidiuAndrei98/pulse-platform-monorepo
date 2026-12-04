Pod::Spec.new do |s|
  s.name = 'SpottrNativeCrashes'
  s.version = '1.0.0'
  s.summary = 'Optional native iOS crash summaries for SPOTTR.'
  s.license = { :type => 'Proprietary' }
  s.author = 'SPOTTR'
  s.homepage = 'https://spottr.ro'
  s.platforms = { :ios => '16.4' }
  s.source = { :git => '' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'MetricKit', 'CryptoKit'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
