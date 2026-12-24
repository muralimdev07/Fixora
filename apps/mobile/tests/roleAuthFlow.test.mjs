import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const mobileRoot = path.resolve(import.meta.dirname, '..');

function readMobileFile(relPath) {
  return fs.readFileSync(path.join(mobileRoot, relPath), 'utf8');
}

test('Welcome -> Mode Selection -> Separate Customer and Technician Auth & Role-Gated Navigators', () => {
  const appSrc = readMobileFile('App.tsx');
  const landingSrc = readMobileFile('src/screens/LandingScreen.tsx');
  const modeSrc = readMobileFile('src/screens/ModeSelectionScreen.tsx');
  const custAuthSrc = readMobileFile('src/screens/CustomerAuthScreen.tsx');
  const custLoginSrc = readMobileFile('src/screens/LoginScreen.tsx');
  const custRegSrc = readMobileFile('src/screens/RegisterScreen.tsx');
  const techAuthSrc = readMobileFile('src/screens/TechnicianAuthScreen.tsx');
  const techLoginSrc = readMobileFile('src/screens/TechnicianLoginScreen.tsx');
  const techRegSrc = readMobileFile('src/screens/TechnicianRegisterScreen.tsx');
  const authCtxSrc = readMobileFile('src/context/AuthContext.tsx');
  const techDashSrc = readMobileFile('src/screens/technician/TechnicianDashboardScreen.tsx');

  // 1. Welcome screen has robot-rise intro animation + slide showcase, ResolveAI tagline & Get Started, no direct login form
  assert.ok(landingSrc.includes('mascotTranslateY'));
  assert.ok(landingSrc.includes('contentOpacity'));
  assert.ok(landingSrc.includes('WELCOME_SLIDES'));
  assert.ok(landingSrc.includes('pagingEnabled'));
  assert.ok(landingSrc.includes('activeSlide'));
  assert.ok(landingSrc.includes('Smart Support. Faster Resolution.'));
  assert.ok(landingSrc.includes('Get Started'));
  assert.ok(landingSrc.includes("navigation.navigate('ModeSelection')"));
  assert.ok(!landingSrc.includes('TextInput'));

  // 2. Mode selection has Customer Mode & Technician Mode only (no Admin mode)
  assert.ok(modeSrc.includes('Customer Mode'));
  assert.ok(modeSrc.includes('Continue as Customer'));
  assert.ok(modeSrc.includes('Technician Mode'));
  assert.ok(modeSrc.includes('Continue as Technician'));
  assert.ok(!modeSrc.includes('Admin Mode'));
  assert.ok(!modeSrc.includes('Shop'));
  const dashSrc = readMobileFile('src/screens/DashboardScreen.tsx');
  const detailSrc = readMobileFile('src/screens/ComplaintDetailScreen.tsx');
  assert.ok(!dashSrc.includes('Find a Registered Technician'));
  assert.ok(!dashSrc.includes('Need Technician'));
  assert.ok(detailSrc.includes('Need Technician'));
  assert.ok(detailSrc.includes('isEscalatedTicket'));
  assert.ok(detailSrc.includes('listAvailableTechniciansApi'));
  assert.ok(detailSrc.includes('!isTerminalTicket && isEscalatedTicket'));

  // 3. Separate Customer Auth screens & required Customer Sign Up fields
  assert.ok(custAuthSrc.includes('Customer Sign In'));
  assert.ok(custAuthSrc.includes('Customer Sign Up'));
  assert.ok(custLoginSrc.includes('loginCustomer'));
  assert.ok(!custLoginSrc.includes('loginTechnician'));
  assert.ok(custRegSrc.includes('registerCustomer'));
  assert.ok(custRegSrc.includes('Full Name'));
  assert.ok(custRegSrc.includes('Email'));
  assert.ok(custRegSrc.includes('Phone Number'));
  assert.ok(custRegSrc.includes('Password'));
  assert.ok(custRegSrc.includes('Confirm Password'));
  assert.ok(!custRegSrc.includes('Account Role'));

  // 4. Separate Technician Auth screens & required Technician Sign Up fields
  assert.ok(techAuthSrc.includes('Technician Sign In'));
  assert.ok(techAuthSrc.includes('Technician Sign Up'));
  assert.ok(techLoginSrc.includes('loginTechnician'));
  assert.ok(!techLoginSrc.includes('loginCustomer'));
  assert.ok(techRegSrc.includes('registerTechnician'));
  assert.ok(techRegSrc.includes('Full Name'));
  assert.ok(techRegSrc.includes('Email'));
  assert.ok(techRegSrc.includes('Phone Number'));
  assert.ok(techRegSrc.includes('Appliance Expertise'));
  assert.ok(techRegSrc.includes('Supported Brands'));
  assert.ok(techRegSrc.includes('Service Area'));

  // 5. Role-gated App.tsx routing + logout returns to AuthStack (Landing)
  assert.ok(appSrc.includes("if (role === 'technician')"));
  assert.ok(appSrc.includes('return <TechnicianNavigator />'));
  assert.ok(appSrc.includes("if (role === 'admin' || role === 'shop_owner')"));
  assert.ok(appSrc.includes('initialRouteName="Landing"'));

  // 6. AuthContext verifies role returned by backend
  assert.ok(authCtxSrc.includes("response.user.role !== 'customer'"));
  assert.ok(authCtxSrc.includes("response.user.role !== 'technician'"));

  // 7. Technician Dashboard manages bookings (Accept/Reject/In Service/Complete)
  assert.ok(techDashSrc.includes('Accept'));
  assert.ok(techDashSrc.includes('Reject'));
  assert.ok(techDashSrc.includes('In Service'));
  assert.ok(techDashSrc.includes('Complete'));
});
